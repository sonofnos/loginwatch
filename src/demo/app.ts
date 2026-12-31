import express from "express";
import { fileURLToPath } from "node:url";
import { protect, type Login, type Options } from "../sdk/server.js";

const page = `<!doctype html><meta charset="utf-8"><title>Demo bank</title>
<form id="f"><input id="u" placeholder="email"><input id="p" type="password" placeholder="password"><button>Sign in</button></form>
<p id="out"></p>
<script type="module">
  import { watchForm, solveChallenge } from "/client.js";
  const signals = watchForm(f);
  f.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = { email: u.value, password: p.value, signals: signals(), deviceToken: localStorage.device };
    const send = () => fetch("/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    let response = await send();
    let data = await response.json();
    if (data.challenge) {
      body.solution = await solveChallenge(data.challenge);
      response = await send();
      data = await response.json();
    }
    if (data.deviceToken) localStorage.device = data.deviceToken;
    out.textContent = response.ok ? "signed in" : data.error;
  });
</script>`;

/** A stand-in bank login with one user, to show the SDK in place. Not a real auth system. */
export function createDemo(options: Omit<Options, "account">) {
  const app = express();
  app.use(express.json({ limit: "8kb" }));
  app.get("/", (_req, res) => void res.type("html").send(page));
  app.get("/client.js", (_req, res) => res.sendFile(fileURLToPath(new URL("../../web/src/client.js", import.meta.url))));
  app.post("/login", protect({ ...options, account: (req) => req.body?.email }), async (req, res) => {
    const ok = req.body.email === "ada@example.com" && req.body.password === "correct horse";
    const { deviceToken } = await (res.locals.login as Login).report(ok);
    if (!ok) return void res.status(403).json({ error: "wrong email or password" });
    res.json({ deviceToken });
  });
  return app;
}
