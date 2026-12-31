import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { Redis } from "ioredis";
import { Engine, type Assessment, type Attempt } from "../src/engine/engine.js";

export const redis = () => new Redis(process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6390/1");
export const SECRET = "x".repeat(32);

export function clock(start = Date.UTC(2026, 0, 1)) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

/** Assess, then report a wrong password if it was let through. */
export async function fail(engine: Engine, attempt: Attempt): Promise<Assessment> {
  const verdict = await engine.assess(attempt);
  if (verdict.action === "allow") await engine.report(verdict.attemptId, false);
  return verdict;
}

export async function listen(app: Express) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
