import { Redis } from "ioredis";
import { Engine, type Attempt } from "../src/engine/engine.js";
import { solve } from "../src/engine/pow.js";
import { attacks, customers, random } from "./traffic.js";

export interface Result {
  attacker: { tries: number; reachedPasswordCheck: number };
  customer: { tries: number; challenged: number; blocked: number };
}

export async function run(redis: Redis, attack: string, seed: number, botSolves: boolean): Promise<Result> {
  await redis.flushdb();
  const start = Date.UTC(2026, 0, 1);
  let now = start - 3_600_000;
  const engine = new Engine(redis, "simulation-secret-not-for-production", () => now);
  const r = random(seed);
  const events = [...customers(r), ...attacks[attack]!(r)].sort((a, b) => a.at - b.at);

  // Returning customers signed in an hour earlier, so their browser holds a device token.
  const devices = new Map<string, string>();
  for (const e of events) {
    if (!e.returning || devices.has(e.account)) continue;
    const first = await engine.assess({ ip: e.ip, account: e.account });
    if (first.action === "allow") devices.set(e.account, (await engine.report(first.attemptId, true)).deviceToken!);
    now += 1000;
  }

  const result: Result = {
    attacker: { tries: 0, reachedPasswordCheck: 0 },
    customer: { tries: 0, challenged: 0, blocked: 0 },
  };
  for (const e of events) {
    now = start + e.at;
    const attempt: Attempt = {
      ip: e.ip, account: e.account,
      signals: { webdriver: false, elapsedMs: 4000, inputs: 12 },
      deviceToken: e.attacker ? undefined : devices.get(e.account),
    };
    let verdict = await engine.assess(attempt);
    const side = e.attacker ? result.attacker : result.customer;
    side.tries++;
    if (verdict.action === "challenge") {
      if (!e.attacker) result.customer.challenged++;
      if (!e.attacker || botSolves) {
        const solution = { challenge: verdict.challenge, counter: solve(verdict.challenge) };
        verdict = await engine.assess({ ...attempt, solution });
      }
    }
    if (verdict.action === "block" && !e.attacker) result.customer.blocked++;
    if (verdict.action === "allow") {
      if (e.attacker) result.attacker.reachedPasswordCheck++;
      await engine.report(verdict.attemptId, e.correct);
    }
  }
  return result;
}
