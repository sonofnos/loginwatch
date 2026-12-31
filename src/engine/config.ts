export const limits = {
  windowMs: 10 * 60_000,
  /** Distinct accounts one address has failed on. */
  sprayAccounts: 5,
  heavySprayAccounts: 20,
  /** Failures from one address, only counted when most of its traffic fails. */
  ipFailures: 10,
  failureRatio: 0.7,
  /** Distinct accounts waiting for an answer from one address at the same moment. */
  inFlight: 30,
  accountFailures: 5,
  accountAddresses: 5,
  subnetAccounts: 15,
  heavySubnetAccounts: 60,
  /** Site-wide: this share of the last few minutes failing means an attack is on. */
  attackRatio: 0.5,
  attackMinAttempts: 50,
  baseDifficulty: 14,
  maxDifficulty: 17,
  blockAt: 100,
  challengeAt: 50,
};
export type Limits = typeof limits;
