# Styca
Get paid for every hour you work, the moment the hour ends. No fees.
Try it in 60 seconds, no sign-up: LIVE_URL/judges (link goes in after the deploy)
Live count: 8 hourly paychecks paid, $0.00 in fees (from the real payment log of the production image, local run, 18 Dec 2026).
Why: early-pay apps charge $1.50 to $9.74 per transfer (South Carolina report, 2026).
How: each finished hour is paid over Fiber Network on CKB testnet, settling in about 0.1 seconds (measured) for almost nothing.
If the employer's system goes down, every finished hour is already paid.
Check it yourself: LIVE_URL/proof lists every payment and its receipt number.
What is real and what is simplified: see the table below (test network, demo hour is 10 or 30 seconds).
Built for: shops and staffing agencies with hourly staff.

![Styca judges demo: employer pane on the left, worker pane with paid hour receipts on the right](docs/screenshots/desktop-judges.png)

## What it does

Hourly workers (shop clerks, baristas, cashiers, shift staff) usually wait one or two weeks for pay they earned today. Apps that pay early charge a fee for it: a South Carolina state report (31 Mar 2026) found fees on 79% of early-pay transfers, from $1.50 to $9.74 each, and New York's Attorney General sued DailyPay and MoneyLion on 14 Apr 2025 over fees that amount to rates "frequently up to 750 percent" a year ([press release](https://ag.ny.gov/press-release/2025/attorney-general-james-sues-payday-lending-companies-exploiting-workers-illegal)).

Styca pays each hour the moment it ends, with a $0.00 fee and a receipt. During the hour, pay lands in small steps so the worker sees it build. If the employer's system goes down mid-shift, every finished hour is already in the worker's balance, and the hour it missed is paid exactly once when it comes back.

| | One hour of pay |
| --- | --- |
| Early-pay app | $18.00 minus a $1.50 to $9.74 fee |
| Styca | $18.00, fee $0.00 |

## Why Fiber?

Paying every hour only works if each payment is instant and costs nothing. A bank transfer takes days. An on-chain transaction for every hour costs a fee each time and waits for a block. With Fiber Network, the shop and the worker open one channel on CKB, once. After that each hourly payment settles between their two Fiber nodes off chain, in well under a second, and between two directly connected nodes the fee is zero. The chain is touched again only when the channel closes.

Measured in the production image (both nodes on one machine): median 64 ms from `send_payment` to `Success`, median 0.11 s from the end of an hour to the money being in the worker node's balance, fee 0 shannons on every payment.

## Screenshots

All taken from a real shift on the production Docker image. Every amount and hash on them is a real Fiber testnet payment.

| | |
| --- | --- |
| ![Worker pane on a phone: $21.60 paid, live pay building up, hour 1 receipt with fee $0.00](docs/screenshots/phone-worker-paid.png) | ![Employer pane on a phone after "Switch off employer server": finished hours stay paid](docs/screenshots/phone-employer-off.png) |
| **Phone, worker side.** Pay rises every second (each step is its own payment). Hour 1 receipt: $18.00, fee $0.00, paid 0.1 s after the hour ended, worker node says Paid. | **Phone, employer switched off.** Maya keeps working. Finished hours stay paid; the missed hour is paid once on restart. |

![Landing page: headline, live proof line from the payment log, latest real receipt](docs/screenshots/desktop-landing.png)
**Landing.** The proof line and the receipt on the right are read from the payment log on every load.

![Proof page: totals, CSV and JSON export, every payment with its hash](docs/screenshots/desktop-proof.png)
**/proof.** Every payment, newest first, with fee, settle time, payment hash and channel id. Exports as CSV or JSON.

## The demo

| Page | What a judge does |
| --- | --- |
| `/judges` | Tap "Watch a live paycheck". A 3 hour shift starts where one demo hour is 10 seconds. You run the employer pane (Pause, Resume, Stop, Switch off employer server, Restart). The worker pane shows pay rising each second and a receipt for each finished hour: amount, fee $0.00, time from end of hour to paid, payment hash, Share on X. Also shows the channel id, the funding tx (linked to the CKB testnet explorer) and both node balances. |
| `/try` | "You are Maya." The worker's view of a shift with 30 second hours. |
| `/proof` | Every payment the app ever made, newest first, with totals and CSV and JSON export. |
| `/docs` | How it works, how Fiber is used, architecture, real vs simplified, what we do not claim, roadmap. |
| `/healthz` | Both nodes up, channel state, balances, server memory. |

No login, no wallet, works on a phone.

## Architecture

```
Browser ──HTTPS──> Styca server (Node, one process) ──> Ledger (SQLite on /data)
                        │  JSON-RPC on 127.0.0.1 only
             ┌──────────┴──────────┐
        fnn node A              fnn node B
        employer, pays          worker, makes invoices
             └──── one channel ────┘
                       │ opened once by a funding tx
                  CKB testnet
```

For each hour (and each live pay step) the worker node makes an invoice (`new_invoice`, currency `Fibt`, description `Styca shift <id> hour <n>`), the employer node pays it (`send_payment`), the server polls `get_payment` until `Success` and checks `get_invoice` on the worker node says `Paid`. The payment hash is the receipt number.

**Paid once, never twice.** Each payout has a key: shift id + hour (+ step for live pay). The ledger row for a key is written before any money moves, and a key can only be written once. The worker invoice is saved on that row before it is paid. After a crash, the server asks the employer node about that payment hash: if it was paid, it records it; if not, it pays the same invoice. Fiber never settles one invoice twice. The test suite kills the real server process five times mid-shift and checks each hour was paid exactly once and the worker node's balance went up by exactly the ledger total.

**Payroll float.** The employer's side of the channel is its payroll float. A shift only starts if the float can pay all of it. Before each payment the server checks the float again; if it is too low, the shift stops safely with a clear message, and everything paid before stays paid. After each shift the worker node sends the demo pay back (testnet only) so the demo can keep running.

**Clean numbers.** Every shift is tagged with a namespace. Tests run as `test`, with their own ledger file, so the public proof numbers only count `live` shifts.

Code map: `server/src/engine.ts` (payout engine), `server/src/db.ts` (ledger), `server/src/fiber.ts` (RPC client), `server/src/http.ts` (API), `web/src` (React + Tailwind UI), `scripts/fiber` (node setup), `scripts/hosted/start.sh` (supervisor), `tests/` (unit, real Fiber, Playwright).

## Run it locally (about 5 minutes)

Needs Linux x86_64, Node 22.13 or newer, `curl` and `openssl`. Ports 8227, 8228, 8237, 8238 and 8080 free.

```bash
git clone https://github.com/levithefirst/styca.git && cd styca
npm ci
npm run fiber:setup   # downloads fnn v0.10.1, checks its sha256, makes 2 throwaway keys,
                      # starts both nodes, funds them from the testnet faucet,
                      # connects them and opens a 3,000 CKB channel (about 4 minutes)
npm run build
npm start             # open http://localhost:8080/judges
```

`npm run fiber:stop` and `npm run fiber:start` stop and start the nodes later. Node data and keys live in `.data/fiber` (git ignored). If the faucet is slow, `npm run fiber:setup` is safe to run again; it picks up where it left off.

### Tests

```bash
npm test               # unit tests: exactly-once keys, crash recovery, pause, stop, float, rate limits
npm run test:fiber     # real testnet payments between the local nodes, plus 5 hard kills of the server mid-shift
npm run test:e2e       # Playwright at 390 px and desktop, including a real demo shift (needs npm run build)
npm run check:copy     # no em or en dashes anywhere, no banned words in user-facing copy
```

Latest run: 12 unit tests, 4 real Fiber tests and 28 Playwright checks, all passing.

## Deploy

One Railway service runs the supervisor, both fnn nodes and the server, with a 0.5 GB volume at `/data`. See [docs/deploy.md](docs/deploy.md). Measured on the production image with a 512 MB cap: 98 to 132 MiB for the whole container with two shifts running, 151 MB on the volume after boot and a shift.

## What is real and what is simplified

| Real | Simplified or out of scope |
| --- | --- |
| Two fnn v0.10.1 nodes on CKB testnet, run by us (no shared public service) | A demo hour is 10 seconds (/judges) or 30 seconds (/try), not 60 minutes |
| Channel opening and its funding transaction on CKB testnet | Dollar amounts use a fixed demo rate (1 CKB = $0.10, demo only); settlement is in testnet CKB |
| Every hourly paycheck and every live pay step is a real Fiber payment | Employer and worker are seeded (Maya's Cafe and Maya); no employer onboarding |
| Payment hashes, fees and settle times, as the nodes report them | Time tracking: the hour is counted by our server clock |
| Worker balance changes, read from the channel state | Both nodes run on one server; a real worker would run or choose their own node or wallet |
| Switch off and restart recovery with exactly-once payout | No cashing out to a bank, no taxes, no payroll compliance |
| Demo refills from worker back to employer | "Switch off employer server" halts the payout service for your shift; the Fiber nodes keep running for other visitors |

No payment in this app is mocked or simulated. If a payment cannot be made, the app shows the error.

## Setup receipts

The first real invoice payment and keysend made while building this, with the channel and funding tx, are in [docs/receipts.md](docs/receipts.md).

## Decisions I made

- **Demo rate 1 CKB = $0.10** (not $0.05) so one $18.00 hour is 180 CKB and a 3,000 CKB channel covers several shifts at once.
- **Live pay inside the hour:** every second (judges) or 3 seconds (try) a real payment of one tenth of the hour's pay; the closing payment at the end of the hour pays the rest, so each hour totals exactly $18.00. Missed steps fold into the closing payment.
- **Invoices for every payment, not keysend**, because a saved invoice is what makes a retry safe: Fiber will not settle it twice. Keysend was tested once (see receipts).
- **Stop pays the time worked** in the unfinished hour, pro rata, under the same hour key.
- **"Switch off employer server"** halts the employer payout service for that one shift instead of killing the shared node process, so one visitor cannot break the demo for others. The real process kill is covered by `npm run test:fiber`.
- **SQLite through Node's built-in `node:sqlite`** instead of better-sqlite3: no native build, smaller image.
- **Plain `node:http`** server and a tiny router in the UI. No framework, no runtime dependencies on the server.
- **Nodes run without public bootnodes.** They only need each other, which keeps memory and disk low.
- **Demo refills:** after each shift the worker node sends the demo pay back so the channel can run for weeks without new faucet funds. These are real payments, shown on /proof, and not counted as paychecks.
- **Rate limits:** one start per visitor every 15 s, at most 2 running shifts, 400 a day, and no start unless the float covers the whole shift.
- **Fonts:** Fraunces for headings, the system sans for text, tabular numbers for money. Self-hosted, no font CDN.
- **Base image** comes through Google's Docker Hub mirror (`mirror.gcr.io`) to avoid Hub pull limits.
- **Logo:** no files were in `public/brand/`, so the site uses a "styca." wordmark and a check-mark favicon until the real logo is ready.
- **Contact** in the footer links to X (@levithefirst).

## Roadmap

1. Real time tracking from a POS or shift app instead of the server clock.
2. Workers bring their own Fiber wallet or node.
3. Stablecoin pay (RUSD over Fiber) so amounts are in dollars.
4. Employer onboarding with a funded channel per location and low float alerts.
5. Agency mode: one staffing agency paying many workers across many client sites.
6. Cash out partners, payroll and tax exports.

## License

MIT, see [LICENSE](LICENSE).
