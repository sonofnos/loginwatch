import type { Request, RequestHandler } from "express";

export interface Options {
  url: string;
  key: string;
  account: (req: Request) => string | undefined;
  /** How long a login may wait for us. */
  timeoutMs?: number;
  /** "allow" keeps customers logging in if loginwatch is down. "block" does not. */
  onError?: "allow" | "block";
  log?: (message: string) => void;
}

export interface Login {
  report(success: boolean): Promise<{ deviceToken?: string }>;
}

/** Express middleware for a login route. The password never leaves your server. */
export function protect(options: Options): RequestHandler {
  const { url, key, account, timeoutMs = 200, onError = "allow", log = console.warn } = options;

  const call = async (path: string, body: unknown) => {
    const response = await fetch(url + path, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`loginwatch answered ${response.status}`);
    return response.json() as Promise<any>;
  };

  return async (req, res, next) => {
    const name = account(req);
    if (!name) return void res.status(400).json({ error: "missing account" });
    let verdict: any;
    try {
      verdict = await call("/v1/assess", {
        // req.ip honours Express "trust proxy". Set that correctly or every user shares one address.
        ip: req.ip,
        account: name,
        signals: req.body?.signals,
        solution: req.body?.solution,
        deviceToken: req.body?.deviceToken,
      });
    } catch (error) {
      log(`loginwatch unavailable, failing ${onError === "allow" ? "open" : "closed"}: ${(error as Error).message}`);
      if (onError === "block") return void res.status(503).json({ error: "try again shortly" });
      res.locals.login = { report: async () => ({}) } satisfies Login;
      return next();
    }
    if (verdict.action === "block") return void res.status(429).json({ error: "too many attempts" });
    if (verdict.action === "challenge") return void res.status(401).json({ challenge: verdict.challenge });
    res.locals.login = {
      report: (success) =>
        call("/v1/report", { attemptId: verdict.attemptId, success }).catch((error: Error) => {
          log(`loginwatch report lost: ${error.message}`);
          return {};
        }),
    } satisfies Login;
    next();
  };
}
