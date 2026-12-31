import { Redis } from "ioredis";
import { Engine } from "../src/engine/engine.js";

const redis = new Redis(process.env.SIM_REDIS_URL ?? "redis://127.0.0.1:6390/3");
await redis.flushdb();
const engine = new Engine(redis, "benchmark-secret-not-for-production");
const total = 20_000;
const concurrency = 50;
const took: number[] = [];
let next = 0;
const started = performance.now();
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < total) {
      const i = next++;
      const t = performance.now();
      const v = await engine.assess({ ip: `10.${(i >> 8) % 250}.${i % 250}.1`, account: `user${i % 5000}` });
      took.push(performance.now() - t);
      if (v.action === "allow") await engine.report(v.attemptId, i % 10 !== 0);
    }
  }),
);
const seconds = (performance.now() - started) / 1000;
took.sort((a, b) => a - b);
const at = (p: number) => took[Math.floor(p * (took.length - 1))]!.toFixed(1);
console.log(`${total} logins, ${concurrency} at a time, one process: ${Math.round(total / seconds)}/s`);
console.log(`assess: p50 ${at(0.5)} ms, p99 ${at(0.99)} ms`);
redis.disconnect();
