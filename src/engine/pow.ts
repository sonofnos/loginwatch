import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const sign = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("base64url");

export function verifySigned(secret: string, token: string): string | null {
  const cut = token.lastIndexOf(".");
  const value = token.slice(0, cut);
  const given = Buffer.from(token.slice(cut + 1));
  const expected = Buffer.from(sign(secret, value));
  return cut > 0 && given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}

/** A proof of work puzzle tied to one account and address, so it cannot be farmed and reused. */
export function issueChallenge(secret: string, subject: string, bits: number, now: number): string {
  const value = [randomBytes(9).toString("base64url"), bits, now + 120_000, sign(secret, subject)].join("~");
  return `${value}.${sign(secret, value)}`;
}

export function leadingZeroBits(hash: Buffer): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte === 0) bits += 8;
    else return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

export function checkSolution(
  secret: string,
  subject: string,
  challenge: string,
  counter: string,
  minBits: number,
  now: number,
): string | null {
  const value = verifySigned(secret, challenge);
  if (!value) return null;
  const [id, bits, expires, owner] = value.split("~");
  if (Number(expires) < now || owner !== sign(secret, subject) || Number(bits) < minBits) return null;
  const hash = createHash("sha256").update(`${challenge}:${counter}`).digest();
  return leadingZeroBits(hash) >= Number(bits) ? id! : null;
}

export function solve(challenge: string): string {
  const bits = Number(challenge.split("~")[1]);
  for (let n = 0; ; n++) {
    if (leadingZeroBits(createHash("sha256").update(`${challenge}:${n}`).digest()) >= bits) return String(n);
  }
}
