#!/usr/bin/env bash
# One command from nothing to a ready payment channel on CKB testnet:
# downloads and verifies fnn, makes two throwaway keys, starts both nodes,
# funds them from the testnet faucet, connects them and opens a channel.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
FIBER_DIR="${FIBER_DIR:-$PWD/.data/fiber}"
mkdir -p "$FIBER_DIR"
fetch_fnn "$FIBER_DIR/bin"
make_node "$FIBER_DIR/bin" "$FIBER_DIR/nodeA" 8228 8227
make_node "$FIBER_DIR/bin" "$FIBER_DIR/nodeB" 8238 8237
FIBER_DIR="$FIBER_DIR" bash "$SCRIPT_DIR/start-local.sh"
node --experimental-strip-types --disable-warning=ExperimentalWarning "$SCRIPT_DIR/bootstrap.ts"
