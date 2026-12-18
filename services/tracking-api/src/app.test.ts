import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import { createApp } from "./app";
import { getPort, loadTrackingEnvironment } from "./index";

const token = Buffer.alloc(32, 7).toString("base64url");
const serviceToken = Buffer.alloc(32, 9).toString("base64url");
const baseEnvironment = {
  NEST_API_URL: "http://nest-internal:3000",
  TRACKING_SERVICE_TOKEN: serviceToken,
  FRONTEND_ORIGINS: "https://repair.example",
};

const publicTrackingData = {
  status: "IN_REPAIR",
  ticketNumber: "RL-2042",
  device: { brand: "Acme", model: "Phone X", type: "PHONE" },
  title: "Screen repair",
  receivedAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  expectedAt: null,
};

type UpstreamFetch = typeof globalThis.fetch;

let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
let serviceUrl: string;

async function startService(
  fetch: UpstreamFetch,
  options: Parameters<typeof createApp>[0] = {},
): Promise<void> {
  const app = createApp({ env: baseEnvironment, fetch, ...options });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  serviceUrl = `http://127.0.0.1:${address.port}`;
}

async function stopService(): Promise<void> {
  if (!server) return;
  const activeServer = server;
  server = undefined;
  await new Promise<void>((resolve, reject) => {
    activeServer.close((error) => error ? reject(error) : resolve());
  });
}

async function postLookup(value: unknown = { token }): Promise<Response> {
  return fetch(`${serviceUrl}/tracking/lookup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("public tracking API", () => {
  afterEach(async () => stopService());

  it("defaults the Express port to 3001 and accepts PORT overrides", () => {
    assert.equal(getPort(undefined), 3001);
    assert.equal(getPort("3100"), 3100);
  });

  it("loads the service environment file without overriding injected runtime values", () => {
    const directory = mkdtempSync(join(tmpdir(), "repairledger-tracking-config-"));
    const envFile = join(directory, ".env");
    const key = "REPAIRLEDGER_TRACKING_CONFIG_TEST";
    const previousValue = process.env[key];

    try {
      writeFileSync(envFile, `${key}=loaded-from-file\n`, "utf8");
      delete process.env[key];
      assert.equal(loadTrackingEnvironment(envFile), true);
      assert.equal(process.env[key], "loaded-from-file");

      process.env[key] = "injected-at-runtime";
      writeFileSync(envFile, `${key}=file-value\n`, "utf8");
      assert.equal(loadTrackingEnvironment(envFile), true);
      assert.equal(process.env[key], "injected-at-runtime");
      assert.equal(loadTrackingEnvironment(join(directory, "missing.env")), false);
    } finally {
      if (previousValue === undefined) delete process.env[key];
      else process.env[key] = previousValue;
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("forwards valid tokens and returns only the approved public fields", async () => {
    let requestedUrl = "";
    let requestedMethod: string | undefined;
    let requestedHeaders: Headers | undefined;
    let requestedBody = "";
    let requestedSignal: AbortSignal | null | undefined;
    const mockFetch: UpstreamFetch = async (input, init) => {
      requestedUrl = input.toString();
      requestedMethod = init?.method;
      requestedHeaders = new Headers(init?.headers);
      requestedBody = String(init?.body);
      requestedSignal = init?.signal;
      return jsonResponse({ ...publicTrackingData, internalId: "private-db-id" });
    };
    await startService(mockFetch);

    const response = await postLookup();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), publicTrackingData);
    assert.equal(requestedUrl, "http://nest-internal:3000/internal/tracking/lookup");
    assert.equal(requestedMethod, "POST");
    assert.equal(requestedHeaders?.get("content-type"), "application/json");
    assert.equal(requestedHeaders?.get("x-tracking-service-token"), serviceToken);
    assert.equal(requestedHeaders?.get("authorization"), null);
    assert.deepEqual(JSON.parse(requestedBody), { token });
    assert.equal(requestedSignal instanceof AbortSignal, true);
  });

  it("rejects malformed and non-canonical tokens without forwarding them", async () => {
    let upstreamCalled = false;
    await startService(async () => {
      upstreamCalled = true;
      return jsonResponse(publicTrackingData);
    });

    for (const invalidToken of [`${token.slice(0, -1)}!`, `${token.slice(0, -1)}d`]) {
      const response = await postLookup({ token: invalidToken });
      assert.equal(response.status, 400);
      assert.doesNotMatch(await response.text(), new RegExp(token));
    }
    assert.equal(upstreamCalled, false);
  });

  it("returns a generic validation error for malformed JSON bodies", async () => {
    await startService(async () => jsonResponse(publicTrackingData));

    const response = await fetch(`${serviceUrl}/tracking/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{invalid-json",
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "Invalid request body." });
  });

  it("fails safely when NestJS URL or service credentials are missing", async () => {
    const mockFetch: UpstreamFetch = async () => {
      throw new Error("upstream must not be called");
    };
    for (const env of [
      { TRACKING_SERVICE_TOKEN: serviceToken },
      { NEST_API_URL: baseEnvironment.NEST_API_URL },
    ]) {
      await startService(mockFetch, { env });
      const response = await postLookup();
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        error: "Tracking service is temporarily unavailable.",
      });
      await stopService();
    }
  });

  it("maps upstream 404 to a generic public not-found response", async () => {
    await startService(async () => jsonResponse({ private: "upstream-detail" }, 404));
    const response = await postLookup();
    assert.equal(response.status, 404);
    const body = await response.text();
    assert.match(body, /Tracking information not found/);
    assert.doesNotMatch(body, /upstream-detail|private/);
  });

  it("hides upstream errors when the NestJS service is unavailable", async () => {
    await startService(async () => {
      throw new Error("secret upstream stack trace");
    });
    const response = await postLookup();
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /secret upstream stack trace/);
  });

  it("returns a generic timeout response when the upstream exceeds its deadline", async () => {
    await startService(
      async (_input, init) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error("Missing abort signal"));
          return;
        }
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
      { upstreamTimeoutMs: 10 },
    );

    const response = await postLookup();
    assert.equal(response.status, 504);
    assert.deepEqual(await response.json(), { error: "Tracking service timed out." });
  });

  it("rate-limits repeated public lookups", async () => {
    await startService(
      async () => jsonResponse(publicTrackingData, 404),
      { rateLimitMax: 2, rateLimitWindowMs: 60_000 },
    );
    assert.equal((await postLookup()).status, 404);
    assert.equal((await postLookup()).status, 404);
    const limited = await postLookup();
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), {
      error: "Too many tracking requests. Please try again later.",
    });
  });

  it("does not leak tokens or upstream details in responses or logs", async () => {
    const mockFetch: UpstreamFetch = async () => jsonResponse({
      private: "sensitive-upstream-payload",
    }, 500);
    await startService(mockFetch);

    const output: string[] = [];
    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;
    const capture = (...args: unknown[]) => output.push(args.map(String).join(" "));
    console.log = capture;
    console.warn = capture;
    console.error = capture;
    try {
      const response = await postLookup();
      assert.equal(response.status, 503);
      const body = await response.text();
      assert.doesNotMatch(body, new RegExp(token));
      assert.doesNotMatch(body, /sensitive-upstream-payload|private/);
    } finally {
      console.log = originalLog;
      console.warn = originalWarn;
      console.error = originalError;
    }
    assert.doesNotMatch(output.join("\n"), new RegExp(token));
    assert.doesNotMatch(output.join("\n"), new RegExp(serviceToken));
    assert.doesNotMatch(output.join("\n"), /sensitive-upstream-payload/);
  });

  it("keeps the existing health routes available and restricts configured CORS origins", async () => {
    await startService(async () => jsonResponse(publicTrackingData));

    const rootResponse = await fetch(serviceUrl);
    assert.equal(rootResponse.status, 200);
    assert.deepEqual(await rootResponse.json(), {
      message: "RepairLedger Tracking API",
      status: "running",
    });
    const healthResponse = await fetch(`${serviceUrl}/health`);
    assert.equal(healthResponse.status, 200);
    assert.deepEqual(await healthResponse.json(), {
      status: "healthy",
      service: "tracking-api",
    });

    const allowed = await fetch(`${serviceUrl}/health`, {
      headers: { origin: "https://repair.example" },
    });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://repair.example");
    const denied = await fetch(`${serviceUrl}/health`, {
      headers: { origin: "https://untrusted.example" },
    });
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
  });
});
