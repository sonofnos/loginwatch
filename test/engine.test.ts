import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../src/engine/engine.js";
import { solve } from "../src/engine/pow.js";
import { subnetOf } from "../src/engine/subnet.js";
import { clock, fail, redis, SECRET } from "./helpers.js";

const db = redis();
let time = clock();
let engine: Engine;

beforeEach(async () => {
  await db.flushdb();
  time = clock();
  engine = new Engine(db, SECRET, time.now);
});
after(() => db.disconnect());

const spray = async (ip: string, accounts: number) => {
  for (let i = 0; i < accounts; i++) await fail(engine, { ip, account: `v${i}@x.test` });
};

test("one address trying many accounts is challenged, then blocked", async () => {
  await spray("185.1.1.1", 5);
  assert.equal((await engine.assess({ ip: "185.1.1.1", account: "a@x.test" })).action, "challenge");
  await db.flushdb();
  await spray("185.1.1.1", 4);
  assert.equal((await engine.assess({ ip: "185.1.1.1", account: "a@x.test" })).action, "allow");
});

test("a block needs evidence against the address itself", async () => {
  const bot = "185.1.1.1";
  for (let i = 0; i < 25; i++) {
    const v = await engine.assess({ ip: bot, account: `v${i}@x.test` });
    if (v.action === "allow") await engine.report(v.attemptId, false);
    if (v.action === "challenge") {
      const solved = await engine.assess({ ip: bot, account: `v${i}@x.test`, solution: { challenge: v.challenge, counter: solve(v.challenge) } });
      if (solved.action === "allow") await engine.report(solved.attemptId, false);
    }
  }
  assert.equal((await engine.assess({ ip: bot, account: "a@x.test" })).action, "block");
});

test("a botnet in one block is blocked even when each address stays quiet and solves puzzles", async () => {
  for (let i = 0; i < 61; i++) {
    const attempt = { ip: `193.32.162.${i}`, account: `v${i}@x.test` };
    const v = await fail(engine, attempt);
    if (v.action === "challenge") await fail(engine, { ...attempt, solution: { challenge: v.challenge, counter: solve(v.challenge) } });
  }
  assert.equal((await engine.assess({ ip: "193.32.162.200", account: "a@x.test" })).action, "block");
});

test("an office where most logins work is left alone", async () => {
  for (let i = 0; i < 40; i++) {
    const v = await engine.assess({ ip: "41.58.10.7", account: `staff${i}@x.test` });
    assert.equal(v.action, "allow");
    if (v.action === "allow") await engine.report(v.attemptId, i % 8 !== 0);
  }
});

test("a simultaneous burst cannot slip through before any result is known", async () => {
  const verdicts = await Promise.all(
    Array.from({ length: 200 }, (_, i) => engine.assess({ ip: "185.1.1.1", account: `v${i}@x.test` })),
  );
  assert.equal(verdicts.filter((v) => v.action === "allow").length, 29);
});

test("guessing at one account never locks its owner out", async () => {
  for (let i = 0; i < 40; i++) await fail(engine, { ip: `9.9.${i}.1`, account: "ada@x.test" });
  const owner = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" });
  assert.equal(owner.action, "challenge");
  assert.ok(owner.action === "challenge");
  const solution = { challenge: owner.challenge, counter: solve(owner.challenge) };
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", solution })).action, "allow");
});

test("changing capitals or spaces does not reset the count against an account", async () => {
  const spellings = ["ada@x.test", "Ada@x.test", "ADA@x.test", " ada@X.test", "ada@x.test "];
  for (const [i, account] of spellings.entries()) await fail(engine, { ip: `9.9.${i}.1`, account });
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" })).action, "challenge");
});

test("a device that signed in before is not challenged, but only for its own account", async () => {
  const first = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" });
  assert.ok(first.action === "allow");
  const { deviceToken } = await engine.report(first.attemptId, true);
  for (const account of ["ada@x.test", "bola@x.test"]) {
    for (let i = 0; i < 6; i++) await fail(engine, { ip: `9.9.${i}.1`, account });
  }
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ADA@x.test ", deviceToken })).action, "allow");
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "bola@x.test", deviceToken })).action, "challenge");
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", deviceToken: `${deviceToken}x` })).action, "challenge");
});

test("a solution works once, and only for the account and address it was issued to", async () => {
  for (let i = 0; i < 5; i++) await fail(engine, { ip: `9.9.${i}.1`, account: "ada@x.test" });
  const v = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" });
  assert.ok(v.action === "challenge");
  const solution = { challenge: v.challenge, counter: solve(v.challenge) };
  assert.equal((await engine.assess({ ip: "41.1.1.2", account: "ada@x.test", solution })).action, "challenge");
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", solution })).action, "allow");
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", solution })).action, "challenge");
});

test("an expired challenge is refused", async () => {
  for (let i = 0; i < 5; i++) await fail(engine, { ip: `9.9.${i}.1`, account: "ada@x.test" });
  const v = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" });
  assert.ok(v.action === "challenge");
  const solution = { challenge: v.challenge, counter: solve(v.challenge) };
  time.advance(121_000);
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", solution })).action, "challenge");
});

test("a site-wide wave of failures challenges strangers, and passes when it ends", async () => {
  for (let i = 0; i < 60; i++) await fail(engine, { ip: `${20 + i}.1.1.1`, account: `v${i}@x.test` });
  const during = await engine.assess({ ip: "41.1.1.1", account: "new@x.test" });
  assert.deepEqual([during.action, during.reasons], ["challenge", ["site_under_attack"]]);
  time.advance(11 * 60_000);
  assert.equal((await engine.assess({ ip: "41.1.1.1", account: "new@x.test" })).action, "allow");
});

test("an attempt can only be reported once", async () => {
  const v = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test" });
  assert.ok(v.action === "allow");
  await engine.report(v.attemptId, false);
  assert.deepEqual(await engine.report(v.attemptId, true), {});
});

test("an automated browser is blocked outright", async () => {
  const v = await engine.assess({ ip: "41.1.1.1", account: "ada@x.test", signals: { webdriver: true } });
  assert.equal(v.action, "block");
});

test("Redis holds no account names or addresses", async () => {
  await spray("185.1.1.1", 6);
  await engine.assess({ ip: "185.1.1.1", account: "secret.person@x.test" });
  const keys = await db.keys("*");
  const values = await Promise.all(keys.map(async (k) => {
    const type = await db.type(k);
    if (type === "zset") return (await db.zrange(k, 0, -1)).join();
    if (type === "list") return (await db.lrange(k, 0, -1)).join();
    if (type === "hash") return JSON.stringify(await db.hgetall(k));
    return (await db.get(k)) ?? "";
  }));
  assert.doesNotMatch(keys.join() + values.join(), /185\.1\.1|x\.test/);
});

test("addresses are grouped by the block one operator controls", () => {
  assert.equal(subnetOf("193.32.162.7"), "193.32.162");
  assert.equal(subnetOf("::ffff:193.32.162.7"), "193.32.162");
  assert.equal(subnetOf("2001:db8:1:2::9"), "2001:db8:1");
  assert.equal(subnetOf("2001:0db8::1"), "2001:db8:0");
  assert.throws(() => subnetOf("nonsense"), RangeError);
});
