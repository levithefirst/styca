#!/usr/bin/env bash
# Hosted supervisor: runs fnn node A (employer), fnn node B (worker) and the
# Styca server in one container. Restarts a node if it exits. Node RPC and P2P
# stay on 127.0.0.1; only the server's $PORT is public.
set -uo pipefail
cd /app
source scripts/fiber/lib.sh

DATA="${STYCA_DATA_DIR:-/data}"
FIBER_DIR="$DATA/fiber"
BIN="${FNN_BIN:-/opt/fnn}"
mkdir -p "$FIBER_DIR"
ensure_password "$FIBER_DIR/.password"

make_node "$BIN" "$FIBER_DIR/nodeA" 8228 8227
make_node "$BIN" "$FIBER_DIR/nodeB" 8238 8237

PIDS=()
run_node() {
  local name="$1"
  while true; do
    prune_node "$FIBER_DIR/$name"
    (cd "$FIBER_DIR" && RUST_LOG="${FNN_LOG:-info}" "$BIN/fnn" -c "$name/config.yml" -d "$name" >> "$name/fnn.log" 2>&1)
    echo "[supervisor] $name exited with $?, restarting in 3 s"
    sleep 3
  done
}

run_node nodeA & PIDS+=($!)
run_node nodeB & PIDS+=($!)

shutdown() {
  echo "[supervisor] stopping"
  [ -n "${SERVER_PID:-}" ] && kill -TERM "$SERVER_PID" 2>/dev/null && wait "$SERVER_PID"
  pkill -TERM -f "$BIN/fnn" 2>/dev/null
  kill "${PIDS[@]}" 2>/dev/null
  exit 0
}
trap shutdown TERM INT

wait_rpc 8227 && wait_rpc 8237
echo "[supervisor] both nodes answer on localhost"

# Fund, connect and open the channel if needed. Runs in the background so the
# site comes up at once and shows an honest "channel not ready" until it is.
(node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/fiber/bootstrap.ts \
  || echo "[supervisor] bootstrap did not finish; the operator can rerun it") &

# Keep logs and old backups small (no external cron, just a loop in here).
(while true; do sleep 1800; prune_node "$FIBER_DIR/nodeA"; prune_node "$FIBER_DIR/nodeB"; done) &

node --max-old-space-size=128 --disable-warning=ExperimentalWarning dist/server/main.js &
SERVER_PID=$!
wait "$SERVER_PID"
echo "[supervisor] server exited, stopping container so the platform restarts it"
pkill -TERM -f "$BIN/fnn" 2>/dev/null
kill "${PIDS[@]}" 2>/dev/null
exit 1
