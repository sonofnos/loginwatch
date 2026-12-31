import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { chromium } from "playwright-core";
import { createDemo } from "../src/demo/app.js";
import { Engine } from "../src/engine/engine.js";
import { createService } from "../src/service/app.js";
import { listen, redis, SECRET } from "./helpers.js";

const db = redis();
const keys = { sdk: "sdk-key", dashboard: "dashboard-key" };
const servers: Server[] = [];
let service = "";
let demo = "";

before(async () => {
  const s = await listen(createService(new Engine(db, SECRET), keys));
  const d = await listen(createDemo({ url: s.url, key: keys.sdk }));
  servers.push(s.server, d.server);
  [service, demo] = [s.url, d.url];
});
beforeEach(() => db.flushdb());
after(() => {
  servers.forEach((s) => s.close().closeAllConnections());
  db.disconnect();
});

const login = (url: string, body: object) =>
  fetch(`${url}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("the middleware protects a login route", async () => {
  assert.equal((await login(demo, { email: "ada@example.com", password: "correct horse" })).status, 200);
  for (let i = 0; i < 5; i++) await login(demo, { email: `v${i}@x.test`, password: "nope" });
  const next = await login(demo, { email: "v9@x.test", password: "nope" });
  assert.equal(next.status, 401);
  assert.ok(((await next.json()) as { challenge: string }).challenge);
});

test("customers can still log in when loginwatch is down, unless you choose otherwise", async () => {
  const quiet = () => {};
  const open = await listen(createDemo({ url: "http://127.0.0.1:1", key: "k", log: quiet }));
  const closed = await listen(createDemo({ url: "http://127.0.0.1:1", key: "k", log: quiet, onError: "block" }));
  servers.push(open.server, closed.server);
  const body = { email: "ada@example.com", password: "correct horse" };
  assert.equal((await login(open.url, body)).status, 200);
  assert.equal((await login(closed.url, body)).status, 503);
});

test("each API needs its own key", async () => {
  const get = (key: string) => fetch(`${service}/v1/stats`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal((await get(keys.sdk)).status, 401);
  assert.equal((await get(keys.dashboard)).status, 200);
  const assess = await fetch(`${service}/v1/assess`, { method: "POST", headers: { authorization: "Bearer dashboard-key" } });
  assert.equal(assess.status, 401);
});

test("a bad address is a 400, not a crash", async () => {
  const response = await fetch(`${service}/v1/assess`, {
    method: "POST",
    headers: { authorization: "Bearer sdk-key", "content-type": "application/json" },
    body: JSON.stringify({ ip: "nonsense", account: "a" }),
  });
  assert.equal(response.status, 400);
});

async function signInWithChrome(args: string[], prepare: () => Promise<unknown> = async () => {}) {
  const browser = await chromium.launch({ channel: "chrome", args, ignoreDefaultArgs: ["--enable-automation"] });
  try {
    const page = await browser.newPage();
    await page.goto(demo);
    await prepare();
    await page.fill("#u", "ada@example.com");
    await page.fill("#p", "correct horse");
    await page.click("button");
    await page.waitForFunction(() => document.querySelector("#out")!.textContent);
    return await page.textContent("#out");
  } finally {
    await browser.close();
  }
}

test("in real Chrome, a script driving the browser is caught", async () => {
  assert.equal(await signInWithChrome([]), "too many attempts");
});

// A known limit, pinned here so nobody assumes otherwise: one launch flag hides the automation.
test("in real Chrome, a bot that hides the flag gets through, after solving any challenge", async () => {
  const guessesAtAda = async () => {
    for (let i = 0; i < 5; i++) {
      await fetch(`${service}/v1/assess`, {
        method: "POST",
        headers: { authorization: "Bearer sdk-key", "content-type": "application/json" },
        body: JSON.stringify({ ip: `9.9.${i}.1`, account: "ada@example.com" }),
      })
        .then((r) => r.json() as Promise<{ attemptId: string }>)
        .then((v) => fetch(`${service}/v1/report`, {
          method: "POST",
          headers: { authorization: "Bearer sdk-key", "content-type": "application/json" },
          body: JSON.stringify({ attemptId: v.attemptId, success: false }),
        }));
    }
  };
  assert.equal(await signInWithChrome(["--disable-blink-features=AutomationControlled"], guessesAtAda), "signed in");
  assert.equal(await db.hget("stats:actions", "challenge"), "1");
});
