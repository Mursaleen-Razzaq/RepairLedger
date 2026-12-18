import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 5_000;
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1_000;

type FetchLike = typeof globalThis.fetch;

interface AppOptions {
  env?: NodeJS.ProcessEnv;
  fetch?: FetchLike;
  upstreamTimeoutMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

interface PublicTrackingResponse {
  status: string;
  ticketNumber: string;
  device: {
    brand: string | null;
    model: string | null;
    type: string;
  };
  title: string;
  receivedAt: string;
  updatedAt: string;
  expectedAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidToken(value: unknown): value is string {
  if (typeof value !== "string" || !TOKEN_PATTERN.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === 32 && decoded.toString("base64url") === value;
}

function isDateString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function getPublicTrackingResponse(value: unknown): PublicTrackingResponse | null {
  if (!isRecord(value) || !isRecord(value.device)) return null;
  const device = value.device;
  if (
    typeof value.status !== "string"
    || typeof value.ticketNumber !== "string"
    || typeof value.title !== "string"
    || !isDateString(value.receivedAt)
    || !isDateString(value.updatedAt)
    || !(value.expectedAt === null || isDateString(value.expectedAt))
    || !isNullableString(device.brand)
    || !isNullableString(device.model)
    || typeof device.type !== "string"
  ) {
    return null;
  }

  return {
    status: value.status,
    ticketNumber: value.ticketNumber,
    device: {
      brand: device.brand,
      model: device.model,
      type: device.type,
    },
    title: value.title,
    receivedAt: value.receivedAt,
    updatedAt: value.updatedAt,
    expectedAt: value.expectedAt,
  };
}

function getUpstreamUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const baseUrl = new URL(value);
    if (
      (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:")
      || baseUrl.username
      || baseUrl.password
      || baseUrl.search
      || baseUrl.hash
    ) {
      return null;
    }
    return new URL("/internal/tracking/lookup", baseUrl);
  } catch {
    return null;
  }
}

function isValidServiceToken(value: string | undefined): value is string {
  if (!value || !TOKEN_PATTERN.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === 32 && decoded.toString("base64url") === value;
}

function createRateLimiter(max: number, windowMs: number): express.RequestHandler {
  const clients = new Map<string, { count: number; resetAt: number }>();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let client = clients.get(key);

    if (!client || now >= client.resetAt) {
      client = { count: 0, resetAt: now + windowMs };
      clients.set(key, client);
    }
    client.count += 1;

    if (clients.size > 1_000) {
      for (const [clientKey, entry] of clients) {
        if (now >= entry.resetAt) clients.delete(clientKey);
      }
    }

    res.setHeader("RateLimit-Limit", max);
    res.setHeader("RateLimit-Remaining", Math.max(0, max - client.count));
    res.setHeader("RateLimit-Reset", Math.ceil(client.resetAt / 1_000));
    if (client.count > max) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((client.resetAt - now) / 1_000)));
      res.status(429).json({ error: "Too many tracking requests. Please try again later." });
      return;
    }
    next();
  };
}

export function createApp(options: AppOptions = {}) {
  const env = options.env ?? process.env;
  const upstreamFetch = options.fetch ?? globalThis.fetch;
  const allowedOrigins = (env.FRONTEND_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const app = express();

  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      callback(null, origin === undefined || allowedOrigins.includes(origin));
    },
  }));
  app.use(express.json({ limit: "4kb", strict: true }));

  app.get("/", (_req, res) => {
    res.json({
      message: "RepairLedger Tracking API",
      status: "running",
    });
  });

  app.get("/health", (_req, res) => {
    res.json({
      status: "healthy",
      service: "tracking-api",
    });
  });

  app.post(
    "/tracking/lookup",
    createRateLimiter(
      options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
      options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
    ),
    async (req, res) => {
      const token = isRecord(req.body) ? req.body.token : undefined;
      if (!isValidToken(token)) {
        res.status(400).json({ error: "A valid tracking token is required." });
        return;
      }

      const upstreamUrl = getUpstreamUrl(env.NEST_API_URL);
      const serviceToken = env.TRACKING_SERVICE_TOKEN;
      if (!upstreamUrl || !isValidServiceToken(serviceToken)) {
        res.status(503).json({ error: "Tracking service is temporarily unavailable." });
        return;
      }

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        options.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
      );

      try {
        const upstreamResponse = await upstreamFetch(upstreamUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-tracking-service-token": serviceToken,
          },
          body: JSON.stringify({ token }),
          signal: controller.signal,
        });

        if (upstreamResponse.status === 404) {
          res.status(404).json({ error: "Tracking information not found." });
          return;
        }
        if (!upstreamResponse.ok) {
          res.status(503).json({ error: "Tracking service is temporarily unavailable." });
          return;
        }

        const publicResponse = getPublicTrackingResponse(await upstreamResponse.json());
        if (!publicResponse) {
          res.status(503).json({ error: "Tracking service is temporarily unavailable." });
          return;
        }
        res.json(publicResponse);
      } catch {
        if (controller.signal.aborted) {
          res.status(504).json({ error: "Tracking service timed out." });
          return;
        }
        res.status(503).json({ error: "Tracking service is temporarily unavailable." });
      } finally {
        clearTimeout(timeout);
      }
    },
  );

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = isRecord(error) ? error.status : undefined;
    if (status === 413) {
      res.status(413).json({ error: "Request body is too large." });
      return;
    }
    if (status === 400) {
      res.status(400).json({ error: "Invalid request body." });
      return;
    }
    res.status(500).json({ error: "Internal server error." });
  };
  app.use(errorHandler);

  return app;
}
