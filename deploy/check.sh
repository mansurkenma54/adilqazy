#!/usr/bin/env bash
# Checks a finished contest from nothing but the file downloaded from the site and the
# Zcash testnet. It creates its own wallet that can only view, and never contacts SealScore.
# Needs Linux, Node 24 and zecd.
# Usage: bash deploy/check.sh sealscore-results.json [sealscore-receipt.json]
set -euo pipefail
umask 077
ZECD=${ZECD:-/opt/zecd/zecd}
FILE=$(realpath "${1:?give the file downloaded from the results page}")
RECEIPT=${2:+$(realpath "$2")}
PORT=${PORT:-18252}
HERE=$(cd "$(dirname "$0")/.." && pwd)
read -r KEY BIRTHDAY < <(node -e '
  const { viewing } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (!/^uview[a-z0-9]+$/.test(viewing?.key) || !Number.isInteger(viewing.birthday)) throw new Error("no viewing key in this file");
  console.log(viewing.key, viewing.birthday)' "$FILE")
DIR=$(mktemp -d)
trap 'kill "${PID:-}" 2>/dev/null; wait 2>/dev/null; rm -rf "$DIR"' EXIT
echo "Creating a viewing-only wallet..."
"$ZECD" --testnet --server zecrocks --datadir "$DIR" init --ufvk "$KEY" --birthday "$BIRTHDAY" > "$DIR/log" 2>&1 \
  || { cat "$DIR/log"; exit 2; }
PASSWORD=$(head -c 32 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9')
printf 'network = "test"\ndatadir = "%s"\n[backend]\nserver = "zecrocks"\n[rpc]\nport = %s\nuser = "adilqazy"\npassword = "%s"\n[health]\nport = %s\n' \
  "$DIR" "$PORT" "$PASSWORD" "$((PORT + 1))" > "$DIR/zecd.toml"
"$ZECD" --conf "$DIR/zecd.toml" >> "$DIR/log" 2>&1 & PID=$!
cd "$HERE"
ZECD_WATCH_URL="http://127.0.0.1:$PORT" ZECD_WATCH_PASSWORD="$PASSWORD" node tools/verify.js --wait "$FILE" ${RECEIPT:+"$RECEIPT"}
