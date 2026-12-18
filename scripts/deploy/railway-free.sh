#!/usr/bin/env bash
# Deploys Styca to the separate Railway Free account. Run only after the owner
# says OK. Every Railway command uses HOME=/workspace/railway-fiber-free so it
# can never read or change ~/.railway or any other Railway account.
#
# Usage: bash scripts/deploy/railway-free.sh            (first deploy)
#        bash scripts/deploy/railway-free.sh redeploy   (ship new code)
set -euo pipefail
RW_HOME="/workspace/railway-fiber-free"
EXPECT_EMAIL="memequant@mail.grokbot.com"
WORKSPACE_ID="9427849d-48c3-4d32-b8a5-a8220cb23943"
SERVICE="styca"
rw() { HOME="$RW_HOME" railway "$@"; }

[ -d "$RW_HOME" ] || { echo "missing $RW_HOME (the Free account's Railway home)"; exit 1; }
who="$(rw whoami 2>&1 || true)"
echo "$who" | grep -q "$EXPECT_EMAIL" || { echo "Railway is not logged in as $EXPECT_EMAIL. Stopping."; exit 1; }
echo "Railway account: $EXPECT_EMAIL (Free workspace $WORKSPACE_ID)"

if [ "${1:-}" = "redeploy" ]; then
  rw up --service "$SERVICE" --detach
  exit 0
fi

rw init --name styca --workspace "$WORKSPACE_ID"
rw add --service "$SERVICE"
rw volume add --service "$SERVICE" --mount-path /data
# Secrets are made here and only stored in Railway. They are never printed or committed.
rw variable set --service "$SERVICE" --skip-deploys \
  "FIBER_SECRET_KEY_PASSWORD=$(openssl rand -hex 24)" \
  "OPERATOR_TOKEN=$(openssl rand -hex 24)" \
  STYCA_NAMESPACE=live \
  STYCA_DATA_DIR=/data \
  STYCA_CHANNEL_FUNDING_CKB=3000 \
  PORT=8080 >/dev/null
rw up --service "$SERVICE" --detach
rw domain --service "$SERVICE" --port 8080
echo "Deployed. First boot funds both nodes from the testnet faucet and opens the channel (about 4 minutes)."
echo "Watch: curl https://<domain>/healthz until ok is true. Then set PUBLIC_URL to the domain:"
echo "  HOME=$RW_HOME railway variable set --service $SERVICE PUBLIC_URL=https://<domain>"
