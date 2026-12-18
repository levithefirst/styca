#!/usr/bin/env bash
# Stops the local fnn nodes started by start-local.sh.
set -euo pipefail
FIBER_DIR="${FIBER_DIR:-$PWD/.data/fiber}"
for name in nodeA nodeB; do
  if [ -f "$FIBER_DIR/$name.pid" ]; then
    kill "$(cat "$FIBER_DIR/$name.pid")" 2>/dev/null && echo "stopped $name" || true
    rm -f "$FIBER_DIR/$name.pid"
  fi
done
