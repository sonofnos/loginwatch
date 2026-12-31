import type { Limits } from "./config.js";

/** Everything the decision depends on. Gathered from Redis, judged here. */
export interface Facts {
  ipFailedAccounts: number;
  ipFailures: number;
  ipSuccesses: number;
  ipInFlight: number;
  subnetFailedAccounts: number;
  subnetFailures: number;
  subnetSuccesses: number;
  accountFailures: number;
  accountAddresses: number;
  siteAttempts: number;
  siteFailures: number;
  trustedDevice: boolean;
  webdriver: boolean;
  /** Form submitted faster than a person can, with no key or pointer input. */
  inhuman: boolean;
}

export type Reason =
  | "automated_browser"
  | "no_human_input"
  | "password_spray"
  | "heavy_spray"
  | "address_failures"
  | "burst"
  | "subnet_spray"
  | "heavy_subnet_spray"
  | "account_guessing"
  | "account_many_addresses"
  | "site_under_attack";

export interface Verdict {
  action: "allow" | "challenge" | "block";
  score: number;
  reasons: Reason[];
}

const ratio = (failures: number, successes: number) => failures / Math.max(1, failures + successes);

export function judge(f: Facts, l: Limits): Verdict {
  const hits: [Reason, number][] = [];
  const hit = (when: boolean, reason: Reason, points: number) => when && hits.push([reason, points]);

  hit(f.webdriver, "automated_browser", l.blockAt);
  hit(f.inhuman, "no_human_input", l.challengeAt);

  // The ratio keeps an office or a mobile carrier, where most logins work, out of this.
  const mostlyFailing = ratio(f.ipFailures, f.ipSuccesses) >= l.failureRatio;
  hit(mostlyFailing && f.ipFailedAccounts >= l.sprayAccounts, "password_spray", 60);
  hit(mostlyFailing && f.ipFailedAccounts >= l.heavySprayAccounts, "heavy_spray", 60);
  hit(mostlyFailing && f.ipFailures >= l.ipFailures, "address_failures", 50);
  hit(f.ipInFlight >= l.inFlight, "burst", 50);
  const subnetFailing = ratio(f.subnetFailures, f.subnetSuccesses) >= l.failureRatio;
  hit(subnetFailing && f.subnetFailedAccounts >= l.subnetAccounts, "subnet_spray", 50);
  hit(subnetFailing && f.subnetFailedAccounts >= l.heavySubnetAccounts, "heavy_subnet_spray", 50);

  const addressScore = hits.reduce((sum, [, points]) => sum + points, 0);

  // Account and site rules skip a device that has logged in to this account before.
  if (!f.trustedDevice) {
    hit(f.accountFailures >= l.accountFailures, "account_guessing", 50);
    hit(f.accountAddresses >= l.accountAddresses, "account_many_addresses", 50);
    hit(
      f.siteAttempts >= l.attackMinAttempts && f.siteFailures / f.siteAttempts >= l.attackRatio,
      "site_under_attack",
      50,
    );
  }

  const score = hits.reduce((sum, [, points]) => sum + points, 0);
  // Anyone can fail logins against your account. If that alone could block it,
  // an attacker could lock you out, so account and site rules only ever challenge.
  const action = addressScore >= l.blockAt ? "block" : score >= l.challengeAt ? "challenge" : "allow";
  return { action, score, reasons: hits.map(([reason]) => reason) };
}

export function difficulty(f: Facts, l: Limits): number {
  return Math.min(l.maxDifficulty, l.baseDifficulty + Math.floor(f.accountFailures / l.accountFailures));
}
