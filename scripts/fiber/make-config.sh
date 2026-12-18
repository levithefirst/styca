#!/usr/bin/env bash
# Writes a testnet config.yml for one Styca node.
# Usage: make-config.sh <template config.yml> <out config.yml> <p2p port> <rpc port>
# The RPC address is always 127.0.0.1 so node RPC is never public.
set -euo pipefail
tpl="$1"; out="$2"; p2p="$3"; rpc="$4"
sed -e "s#/ip4/0.0.0.0/tcp/8228#/ip4/127.0.0.1/tcp/${p2p}#" \
    -e "s#listening_addr: \"127.0.0.1:8227\"#listening_addr: \"127.0.0.1:${rpc}\"#" \
    -e "s#announce_listening_addr: true#announce_listening_addr: false#" \
    -e '/bootnode_addrs:/,/^  announce_listening_addr/{/^    - "\/ip4/d}' \
    -e 's#^  bootnode_addrs:#  bootnode_addrs: []#' \
    "$tpl" > "$out"
grep -q "127.0.0.1:${rpc}" "$out" || { echo "rpc port not set in $out" >&2; exit 1; }
