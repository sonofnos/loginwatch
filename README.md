# loginwatch

Stops automated attacks on a login: password spraying, credential stuffing and
guessing at one account. It has a server SDK (Express), a small browser SDK, a
scoring service on Redis and a dashboard.

The application asks before checking a password, then reports the result.
loginwatch answers allow, challenge (a proof of work puzzle) or block.

```ts
app.post("/login", protect({ url, key, account: (req) => req.body.email }), async (req, res) => {
  const ok = await checkPassword(req.body);
  await res.locals.login.report(ok);
});
```

## Decisions

**An outage must not lock customers out.** The SDK waits 200 ms, then lets the
login through. `onError: "block"` reverses that.

**Account rules never block.** Anyone can type your email with a wrong password.
If that could block you, an attacker could lock you out, so it only challenges,
and a device that has signed in before skips the challenge.

**Failures are judged against successes.** An office or a mobile carrier sends
many accounts from one address, and most of them work.

**Requests count before their result is known.** Otherwise 200 simultaneous
guesses all pass while the failure counter still reads zero.

**Browser signals only add suspicion.** They can be forged.

**No passwords, and no names in Redis.** Accounts and addresses are stored as
keyed hashes.

## What it catches, and what it does not

Synthetic traffic, five seeds. I wrote both the attacks and the rules, so treat
this as a test of the design, not a claim about real attackers.

| attack | guesses that reached the password check | same, bot solves puzzles | customers challenged | customers blocked |
| --- | --- | --- | --- | --- |
| none (customers only) | n/a | n/a | 0.0% | 0.0% |
| one address, 300 accounts | 1.7% | 3.3% | 0.0% | 0.0% |
| one /24, 100 addresses | 5.0% | 20.0% | 0.0% | 0.0% |
| 600 addresses, one try each | 65.7% | 100.0% | 5.7% | 0.0% |
| one account, 100 addresses | 2.5% | 100.0% | 0.1% | 0.0% |
| one address, one try every 3 min | 100.0% | 100.0% | 0.0% | 0.0% |

The last three rows matter most. A widely spread botnet that solves puzzles is
slowed but not stopped, and an attacker who is patient enough is not seen at all.
Catching those needs signals this does not collect: address reputation, leaked
password checks and much longer windows.

One thing the simulation changed: a botnet inside one /24 that solved puzzles
first got every guess through, so I added a block for a heavy spray from one
block of addresses.

In real Chrome, a script driving the browser is blocked. The same script with
one launch flag (`--disable-blink-features=AutomationControlled`) gets in after
solving any challenge. There is a test that shows it.

## Run it

Needs Node 22, Docker, and Chrome for the browser tests.

```bash
docker run -d -p 127.0.0.1:6390:6379 redis:7-alpine
npm ci
npm test            # engine, HTTP and real browser tests
npm run simulate    # the table above, takes a few minutes
npm run bench
npm run demo        # a login page and the dashboard
```

On my laptop, one process handles about 6,000 logins a second with `assess` at
4 ms p50 and 13 ms p99, with Redis on the same machine.

## Not built

Android and iOS SDKs, address reputation, per-customer tenants and TLS
termination. The demo login is a stand-in with one user. Nothing is deployed.
