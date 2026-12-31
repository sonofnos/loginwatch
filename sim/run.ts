import { Redis } from "ioredis";
import { run } from "./harness.js";
import { attacks } from "./traffic.js";

const redis = new Redis(process.env.SIM_REDIS_URL ?? "redis://127.0.0.1:6390/2");
const seeds = [1, 2, 3, 4, 5];
const pct = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "n/a");

console.log("| attack | guesses that reached the password check | same, bot solves puzzles | customers challenged | customers blocked |");
console.log("| --- | --- | --- | --- | --- |");
for (const attack of Object.keys(attacks)) {
  let tries = 0, reached = 0, solving = 0, customers = 0, challenged = 0, blocked = 0;
  for (const seed of seeds) {
    const plain = await run(redis, attack, seed, false);
    const clever = await run(redis, attack, seed, true);
    tries += plain.attacker.tries;
    reached += plain.attacker.reachedPasswordCheck;
    solving += clever.attacker.reachedPasswordCheck;
    customers += plain.customer.tries;
    challenged += plain.customer.challenged;
    blocked += plain.customer.blocked;
  }
  console.log(`| ${attack} | ${pct(reached, tries)} | ${pct(solving, tries)} | ${pct(challenged, customers)} | ${pct(blocked, customers)} |`);
}
redis.disconnect();
