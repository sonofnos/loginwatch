import { timingSafeEqual } from "node:crypto";
import express, { type RequestHandler } from "express";
import { fileURLToPath } from "node:url";
import type { Engine } from "../engine/engine.js";

export function requireKey(key: string): RequestHandler {
  const expected = Buffer.from(`Bearer ${key}`);
  return (req, res, next) => {
    const given = Buffer.from(req.headers.authorization ?? "");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
    res.status(401).json({ error: "bad key" });
  };
}

const short = (v: unknown, max = 320): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

export function createService(engine: Engine, keys: { sdk: string; dashboard: string }) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "8kb" }));

  app.post("/v1/assess", requireKey(keys.sdk), async (req, res) => {
    const { ip, account, signals, deviceToken, solution } = req.body ?? {};
    if (!short(ip, 64) || !short(account)) return void res.status(400).json({ error: "ip and account are required" });
    try {
      res.json(await engine.assess({
        ip, account,
        signals: typeof signals === "object" && signals ? signals : undefined,
        deviceToken: short(deviceToken, 200) ? deviceToken : undefined,
        solution: short(solution?.challenge, 300) && short(solution?.counter, 20) ? solution : undefined,
      }));
    } catch (error) {
      if (error instanceof RangeError) return void res.status(400).json({ error: error.message });
      throw error;
    }
  });

  app.post("/v1/report", requireKey(keys.sdk), async (req, res) => {
    const { attemptId, success } = req.body ?? {};
    if (!short(attemptId, 64) || typeof success !== "boolean") return void res.status(400).json({ error: "bad report" });
    res.json(await engine.report(attemptId, success));
  });

  app.get("/v1/stats", requireKey(keys.dashboard), async (_req, res) => {
    res.json(await engine.stats());
  });

  app.use(express.static(fileURLToPath(new URL("../../dashboard", import.meta.url))));
  return app;
}
