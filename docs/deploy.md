# Deploy notes

Styca runs as one Railway service: a supervisor script starts fnn node A (employer), fnn node B (worker) and the Node server. Node data, keys and the ledger live on a 0.5 GB volume at `/data`. Only the server's HTTP port is public; node RPC (8227, 8237) and P2P (8228, 8238) listen on 127.0.0.1.

## Account rule

Use only the separate Railway Free account (memequant@mail.grokbot.com, workspace `9427849d-48c3-4d32-b8a5-a8220cb23943`). Every command is prefixed with `HOME=/workspace/railway-fiber-free`. `scripts/deploy/railway-free.sh` does this for you and stops if a different account is logged in. It never reads `~/.railway`.

## Steps (after the owner's OK)

```bash
bash scripts/deploy/railway-free.sh
```

It creates the project in the Free workspace, adds the service and the `/data` volume, sets these variables, deploys the Dockerfile and makes a public domain:

| Variable | Value |
| --- | --- |
| `FIBER_SECRET_KEY_PASSWORD` | random, made at deploy time, encrypts the node keys on the volume |
| `OPERATOR_TOKEN` | random, made at deploy time, unlocks `/api/operator/*` |
| `STYCA_NAMESPACE` | `live` |
| `STYCA_DATA_DIR` | `/data` |
| `STYCA_CHANNEL_FUNDING_CKB` | `3000` |
| `PUBLIC_URL` | set after the domain exists |

On first boot the supervisor makes two fresh throwaway testnet keys on the volume, starts both nodes, claims 10,000 testnet CKB for each from the faucet, connects them and opens a 3,000 CKB channel. This took about 4 minutes in a local run of the same image. `/healthz` returns 503 until the channel is ready; Railway's health check uses `/livez`.

## Operator tools

All need `Authorization: Bearer $OPERATOR_TOKEN`. Get the token with `HOME=/workspace/railway-fiber-free railway variable list --service styca --kv`.

| Route | What it does |
| --- | --- |
| `POST /api/operator/refill` | worker node sends past demo pay back to the employer node (testnet only) |
| `POST /api/operator/open-channel` `{"fundingCkb": 2000}` | opens another channel from A to B. Optional `pubkey` and `address` open it to another testnet node instead, so outside invoices can find a route |
| `POST /api/operator/pin-channel` `{"channelId": "0x..."}` | makes the server use a specific ready channel |

After each shift the server refills automatically, and it retries any refill that did not go through once a minute, so the payroll float stays topped up.

## Budgets, measured on the same image (512 MB memory cap, local run)

| | Measured |
| --- | --- |
| Whole container memory, idle after boot | 98 to 119 MiB |
| Whole container memory, two shifts running at once | 105 to 132 MiB |
| Four shifts running at once (the server limit), local run, server plus both fnn nodes, summed process RSS | peak about 330 MiB (server 137, nodes 97 and 98) |
| Node server RSS (`/healthz` reports it) | about 80 MB idle, 126 to 137 MB with four shifts |
| fnn binary in the image | 75 MB (`/opt/fnn`, not on the volume) |
| Volume after boot and one shift | 151 MB (node A 75 MB, node B 75 MB, ledger under 1 MB) |

The nodes run without the public bootnodes (they only need each other), which keeps their memory and store small. On the build box, nodes joined to the public network used about 105 to 112 MB RSS each, so even that case fits the 512 MB budget. Re-measure after the first day on Railway with `/healthz` and the Railway metrics tab.

Logs and old fnn backups are pruned on every node start and every 30 minutes (no external cron). Each node log is capped at 20 MB.

## Rate limits

One shift start per visitor every 15 seconds, at most 4 shifts running at once (a shift paused for more than 60 seconds is stopped and stops counting), at most 400 shifts a day, and no shift starts unless the payroll float, after reserving what running shifts still owe, can pay all of it. Outside invoices: 5 CKB each, 3 an hour per visitor, 50 CKB a day in total. These are env settings (`STYCA_START_COOLDOWN_MS`, `STYCA_MAX_RUNNING_SHIFTS`, `STYCA_MAX_SHIFTS_PER_DAY`, `STYCA_PAUSED_AUTO_STOP_MS`, `STYCA_EXTERNAL_MAX_PER_HOUR`, `STYCA_EXTERNAL_MAX_CKB`, `STYCA_EXTERNAL_MAX_CKB_PER_DAY`).

## Redeploy

```bash
bash scripts/deploy/railway-free.sh redeploy
```

The volume keeps the node keys, the channel and the ledger, so receipts survive redeploys.
