#!/usr/bin/env bash
# Shared helpers for running Styca's two fnn testnet nodes.
# Used by setup-local.sh, start-local.sh and the hosted supervisor.

FNN_VERSION="v0.10.1"
FNN_URL="https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/fnn_${FNN_VERSION}-x86_64-linux-portable.tar.gz"
FNN_SHA256="07774eb9a53ca969fd96440b4a852530ad31039ed536cf5fa63d2f97d3817368"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# fetch_fnn <bin dir>: downloads fnn and verifies the binary checksum.
fetch_fnn() {
  local bin="$1"
  mkdir -p "$bin"
  if [ -x "$bin/fnn" ] && echo "${FNN_SHA256}  $bin/fnn" | sha256sum -c --status; then
    return 0
  fi
  local tmp
  tmp="$(mktemp -d)"
  echo "downloading fnn ${FNN_VERSION}"
  curl -fsSL "$FNN_URL" -o "$tmp/fnn.tar.gz"
  tar xzf "$tmp/fnn.tar.gz" -C "$tmp"
  echo "${FNN_SHA256}  $tmp/fnn" | sha256sum -c - || { echo "fnn checksum mismatch, refusing to run it" >&2; rm -rf "$tmp"; return 1; }
  install -m 0755 "$tmp/fnn" "$bin/fnn"
  install -m 0755 "$tmp/fnn-cli" "$bin/fnn-cli"
  cp "$tmp/config/testnet/config.yml" "$bin/testnet-config.yml"
  rm -rf "$tmp"
}

# make_node <bin dir> <node dir> <p2p port> <rpc port>: key + config, once.
make_node() {
  local bin="$1" dir="$2" p2p="$3" rpc="$4"
  mkdir -p "$dir/ckb"
  chmod 700 "$dir"
  if [ ! -s "$dir/ckb/key" ]; then
    (umask 077 && openssl rand -hex 32 > "$dir/ckb/key")
    echo "generated a new throwaway testnet key in $dir/ckb/key"
  fi
  "$SCRIPT_DIR/make-config.sh" "$bin/testnet-config.yml" "$dir/config.yml" "$p2p" "$rpc"
}

# ensure_password <file>: the password that encrypts node keys at rest.
ensure_password() {
  local f="$1"
  if [ -n "${FIBER_SECRET_KEY_PASSWORD:-}" ]; then return 0; fi
  if [ ! -s "$f" ]; then (umask 077 && openssl rand -hex 24 > "$f"); fi
  FIBER_SECRET_KEY_PASSWORD="$(cat "$f")"
  export FIBER_SECRET_KEY_PASSWORD
}

# prune_node <node dir>: keeps disk small (old fnn backups, big logs).
prune_node() {
  local dir="$1"
  find "$dir" -maxdepth 3 -name '*.bak*' -mtime +1 -exec rm -rf {} + 2>/dev/null || true
  if [ -f "$dir/fnn.log" ] && [ "$(stat -c %s "$dir/fnn.log")" -gt 20000000 ]; then
    tail -c 2000000 "$dir/fnn.log" > "$dir/fnn.log.tmp" && mv "$dir/fnn.log.tmp" "$dir/fnn.log"
  fi
}

# wait_rpc <port>: waits until node_info answers.
wait_rpc() {
  local port="$1"
  for _ in $(seq 1 120); do
    if curl -fs -m 2 -X POST -H 'content-type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[{}]}' "http://127.0.0.1:$port" >/dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "node on rpc port $port did not start" >&2
  return 1
}
