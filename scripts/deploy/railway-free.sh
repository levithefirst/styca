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

# The workspace id is verified by Railway itself: init fails if it is not a workspace of the logged in account.
rw init --name styca --workspace "$WORKSPACE_ID"
rw add --service "$SERVICE"
# `railway volume add` has no --service flag; it works on the linked service.
rw service link "$SERVICE" || true
rw volume add --mount-path /data
# Secrets are made here and only stored in Railway. They are never printed or committed.
rw variable set --service "$SERVICE" --skip-deploys \
  "FIBER_SECRET_KEY_PASSWORD=$(openssl rand -hex 24)" \
  "OPERATOR_TOKEN=$(openssl rand -hex 24)" \
  STYCA_NAMESPACE=live \
  STYCA_DATA_DIR=/data \
  STYCA_CHANNEL_FUNDING_CKB=3000 \
  PORT=8080 >/dev/null
rw up --service "$SERVICE" --detach
domain_out="$(rw domain --service "$SERVICE" --port 8080)"
echo "$domain_out"
DOMAIN_URL="$(echo "$domain_out" | grep -oE 'https://[A-Za-z0-9.-]+' | head -1 || true)"
if [ -n "$DOMAIN_URL" ]; then
  # set after the domain exists; used for sitemap.xml and robots.txt
  rw variable set --service "$SERVICE" "PUBLIC_URL=$DOMAIN_URL" >/dev/null
  echo "PUBLIC_URL set to $DOMAIN_URL"
else
  echo "Could not read the domain from the output. Set it by hand:"
  echo "  HOME=$RW_HOME railway variable set --service $SERVICE PUBLIC_URL=https://<domain>"
fi
echo "Deployed. First boot funds both nodes from the testnet faucet and opens the channel (about 4 minutes)."
echo "Watch: curl <domain>/healthz until ok is true."
