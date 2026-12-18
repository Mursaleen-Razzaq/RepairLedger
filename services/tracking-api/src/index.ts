import { createApp } from "./app";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_PORT = 3001;

export function getPort(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

export function loadTrackingEnvironment(
  envFile = resolve(__dirname, "../.env"),
): boolean {
  if (!existsSync(envFile)) return false;
  process.loadEnvFile(envFile);
  return true;
}

if (require.main === module) {
  loadTrackingEnvironment();
  const port = getPort(process.env.PORT);
  createApp().listen(port, () => {
    console.log(`Tracking API listening on port ${port}`);
  });
}
