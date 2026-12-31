/** Synthetic traffic. I designed both the attacks and the defence, so read the numbers with that in mind. */
export interface Event {
  at: number;
  ip: string;
  account: string;
  correct: boolean;
  attacker: boolean;
  returning?: boolean;
}

export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const address = (r: Rand) => [11 + (r() * 180) | 0, (r() * 255) | 0, (r() * 255) | 0, 1 + ((r() * 250) | 0)].join(".");
export const DURATION = 10 * 60_000;

/** Ordinary people: some mistype, sixty share one office address, a carrier puts many behind one /24. */
export function customers(r: Rand): Event[] {
  const events: Event[] = [];
  const person = (at: number, ip: string, account: string) => {
    const returning = r() < 0.7;
    if (r() < 0.1) {
      events.push({ at, ip, account, correct: false, attacker: false, returning });
      at += 8_000 + r() * 20_000;
    }
    events.push({ at, ip, account, correct: true, attacker: false, returning });
  };
  for (let i = 0; i < 200; i++) person(r() * DURATION, address(r), `home${i}@x.test`);
  for (let i = 0; i < 60; i++) person(180_000 + r() * 120_000, "41.58.10.7", `office${i}@x.test`);
  for (let i = 0; i < 60; i++) person(r() * DURATION, `105.112.20.${1 + ((r() * 40) | 0)}`, `mobile${i}@x.test`);
  return events;
}

const guess = (at: number, ip: string, account: string): Event => ({ at, ip, account, correct: false, attacker: true });
const many = (n: number, make: (i: number) => Event) => Array.from({ length: n }, (_, i) => make(i));

export const attacks: Record<string, (r: Rand) => Event[]> = {
  "none (customers only)": () => [],
  "one address, 300 accounts": () => many(300, (i) => guess(60_000 + i * 1000, "185.220.101.4", `v${i}@x.test`)),
  "one /24, 100 addresses": () => many(300, (i) => guess(60_000 + i * 1000, `193.32.162.${1 + (i % 100)}`, `v${i}@x.test`)),
  "600 addresses, one try each": (r) => many(600, (i) => guess(60_000 + i * 500, address(r), `v${i}@x.test`)),
  "one account, 100 addresses": (r) => {
    const bots = many(100, () => guess(0, address(r), ""));
    return many(200, (i) => guess(60_000 + i * 1500, bots[i % 100]!.ip, "home1@x.test"));
  },
  "one address, one try every 3 min": () => many(4, (i) => guess(i * 180_000, "91.240.118.9", `v${i}@x.test`)),
};
