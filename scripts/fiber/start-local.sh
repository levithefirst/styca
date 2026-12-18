#!/usr/bin/env bash
# Starts the two local fnn testnet nodes (employer A on RPC 8227, worker B on RPC 8237).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
FIBER_DIR="${FIBER_DIR:-$PWD/.data/fiber}"
ensure_password "$FIBER_DIR/.password"
for spec in "nodeA 8228 8227" "nodeB 8238 8237"; do
  set -- $spec
  name="$1"; rpc="$3"
  if [ -f "$FIBER_DIR/$name.pid" ] && kill -0 "$(cat "$FIBER_DIR/$name.pid")" 2>/dev/null; then
    echo "$name already running"; continue
  fi
  prune_node "$FIBER_DIR/$name"
  cd "$FIBER_DIR"
  nohup "$FIBER_DIR/bin/fnn" -c "$name/config.yml" -d "$name" >> "$name/fnn.log" 2>&1 < /dev/null &
  echo $! > "$FIBER_DIR/$name.pid"
  cd - > /dev/null
  wait_rpc "$rpc"
  echo "$name up on 127.0.0.1:$rpc"
done
