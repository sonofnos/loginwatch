import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { limits as defaults, type Limits } from "./config.js";
import { checkSolution, issueChallenge, sign, verifySigned } from "./pow.js";
import { difficulty, judge, type Facts, type Reason } from "./rules.js";
import { subnetOf } from "./subnet.js";

export interface Attempt {
  ip: string;
  account: string;
  signals?: { webdriver?: boolean; elapsedMs?: number; inputs?: number };
  deviceToken?: string;
  solution?: { challenge: string; counter: string };
}

export type Assessment =
  | { action: "allow"; attemptId: string; score: number; reasons: Reason[] }
  | { action: "challenge"; challenge: string; score: number; reasons: Reason[] }
  | { action: "block"; score: number; reasons: Reason[] };

export class Engine {
  private readonly limits: Limits;

  constructor(
    private readonly redis: Redis,
    private readonly secret: string,
    private readonly now: () => number = Date.now,
    overrides: Partial<Limits> = {},
  ) {
    if (secret.length < 16) throw new Error("secret must be at least 16 characters");
    this.limits = { ...defaults, ...overrides };
  }

  /** Accounts and addresses are stored as keyed hashes. A Redis dump names nobody. */
  private hide = (value: string) => sign(this.secret, `id:${value}`).slice(0, 22);

  async assess(input: Attempt): Promise<Assessment> {
    const now = this.now();
    const ip = this.hide(input.ip);
    const subnet = this.hide(subnetOf(input.ip));
    const account = this.hide(input.account.trim().toLowerCase());
    const id = randomUUID();

    const facts = await this.gather(ip, subnet, account, id, now);
    facts.trustedDevice = this.trusts(input.deviceToken, account);
    facts.webdriver = input.signals?.webdriver === true;
    facts.inhuman =
      input.signals !== undefined && input.signals.inputs === 0 && (input.signals.elapsedMs ?? Infinity) < 500;

    const verdict = judge(facts, this.limits);
    let action = verdict.action;

    if (action === "challenge" && input.solution) {
      const solved = checkSolution(
        this.secret, `${account}|${ip}`, input.solution.challenge, input.solution.counter,
        difficulty(facts, this.limits), now,
      );
      // NX makes each solution good for exactly one attempt.
      if (solved && (await this.redis.set(`solved:${solved}`, "1", "PX", 130_000, "NX"))) action = "allow";
    }

    await this.log(now, action, verdict.reasons, ip, account);
    const result = { score: verdict.score, reasons: verdict.reasons };
    if (action === "block") return { action, ...result };
    if (action === "challenge") {
      const challenge = issueChallenge(this.secret, `${account}|${ip}`, difficulty(facts, this.limits), now);
      // No password was checked, so this attempt must not count as one in flight.
      await this.redis.zrem(`flight:${ip}`, account);
      return { action, challenge, ...result };
    }
    await this.redis.set(`attempt:${id}`, JSON.stringify({ ip, subnet, account }), "EX", 300);
    return { action, attemptId: id, ...result };
  }

  /** The application says how the password check went. Each attempt can be reported once. */
  async report(attemptId: string, success: boolean): Promise<{ deviceToken?: string }> {
    const stored = await this.redis.getdel(`attempt:${attemptId}`);
    if (!stored) return {};
    const { ip, subnet, account } = JSON.parse(stored) as Record<"ip" | "subnet" | "account", string>;
    const now = this.now();
    const tx = this.redis.multi();
    tx.zrem(`flight:${ip}`, account);
    const add = (key: string, member: string) => {
      tx.zadd(key, now, member);
      tx.pexpire(key, this.limits.windowMs);
    };
    if (success) {
      add(`ok:ip:${ip}`, attemptId);
      add(`ok:net:${subnet}`, attemptId);
    } else {
      add(`fail:ip:${ip}`, attemptId);
      add(`fail:net:${subnet}`, attemptId);
      add(`fail:acc:${account}`, attemptId);
      add(`accounts:ip:${ip}`, account);
      add(`accounts:net:${subnet}`, account);
      add(`addresses:acc:${account}`, ip);
      const minute = `site:fail:${Math.floor(now / 60_000)}`;
      tx.incr(minute);
      tx.expire(minute, 600);
    }
    await tx.exec();
    return success ? { deviceToken: this.deviceToken(account) } : {};
  }

  async stats() {
    const [counts, reasons, recent] = await Promise.all([
      this.redis.hgetall("stats:actions"),
      this.redis.hgetall("stats:reasons"),
      this.redis.lrange("stats:recent", 0, 49),
    ]);
    return { counts, reasons, recent: recent.map((row) => JSON.parse(row) as unknown) };
  }

  private async gather(ip: string, subnet: string, account: string, id: string, now: number): Promise<Facts> {
    const since = now - this.limits.windowMs;
    const minute = Math.floor(now / 60_000);
    const minutes = [0, 1, 2, 3, 4].map((back) => minute - back);

    // One MULTI, so a thousand simultaneous requests each see the ones before them.
    const tx = this.redis.multi();
    tx.zadd(`flight:${ip}`, now, account);
    tx.pexpire(`flight:${ip}`, 30_000);
    tx.zremrangebyscore(`flight:${ip}`, 0, now - 30_000);
    tx.incr(`site:all:${minute}`);
    tx.expire(`site:all:${minute}`, 600);
    const keys = [
      `accounts:ip:${ip}`, `fail:ip:${ip}`, `ok:ip:${ip}`,
      `accounts:net:${subnet}`, `fail:net:${subnet}`, `ok:net:${subnet}`,
      `fail:acc:${account}`, `addresses:acc:${account}`,
    ];
    for (const key of keys) tx.zcount(key, since, "+inf");
    tx.zcard(`flight:${ip}`);
    tx.mget(minutes.map((m) => `site:all:${m}`));
    tx.mget(minutes.map((m) => `site:fail:${m}`));

    const replies = (await tx.exec())!.map(([error, value]) => {
      if (error) throw error;
      return value;
    });
    const [ipFailedAccounts, ipFailures, ipSuccesses, subnetFailedAccounts, subnetFailures, subnetSuccesses,
      accountFailures, accountAddresses, ipInFlight] = replies.slice(5, 14) as number[];
    const total = (values: unknown) => (values as (string | null)[]).reduce((sum, v) => sum + Number(v ?? 0), 0);

    return {
      ipFailedAccounts: ipFailedAccounts!, ipFailures: ipFailures!, ipSuccesses: ipSuccesses!,
      ipInFlight: ipInFlight!, subnetFailedAccounts: subnetFailedAccounts!,
      subnetFailures: subnetFailures!, subnetSuccesses: subnetSuccesses!,
      accountFailures: accountFailures!, accountAddresses: accountAddresses!,
      siteAttempts: total(replies[14]), siteFailures: total(replies[15]),
      trustedDevice: false, webdriver: false, inhuman: false,
    };
  }

  private deviceToken(account: string): string {
    const value = `${account}~${this.now() + 90 * 86_400_000}`;
    return `${value}.${sign(this.secret, `device:${value}`)}`;
  }

  private trusts(token: string | undefined, account: string): boolean {
    if (!token) return false;
    const cut = token.lastIndexOf(".");
    const value = token.slice(0, cut);
    const [owner, expires] = value.split("~");
    return verifySigned(this.secret, `device:${value}.${token.slice(cut + 1)}`) !== null
      && owner === account && Number(expires) > this.now();
  }

  private async log(at: number, action: string, reasons: Reason[], ip: string, account: string) {
    const tx = this.redis.multi();
    tx.hincrby("stats:actions", action, 1);
    for (const reason of reasons) tx.hincrby("stats:reasons", reason, 1);
    if (action !== "allow") {
      tx.lpush("stats:recent", JSON.stringify({ at, action, reasons, ip: ip.slice(0, 8), account: account.slice(0, 8) }));
      tx.ltrim("stats:recent", 0, 199);
    }
    await tx.exec();
  }
}
