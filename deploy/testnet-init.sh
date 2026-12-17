#!/usr/bin/env bash
# Creates the TESTNET wallets AdilQazy needs. Run as a normal Linux user, with the
# daemons stopped. Safe to run again: it only adds what is missing.
#   spend     pays for records and holds spending keys
#   watch     reads the mailboxes and has viewing keys only
# Every contest gets its own mailbox, so publishing the viewing key of a finished
# contest shows nothing about the others. MAILBOXES sets how many to prepare.
# Seed phrases go to files readable only by this user, never to the screen.
set -euo pipefail
umask 077
ZECD=${ZECD:-/opt/zecd/zecd}
ROOT=${ADILQAZY_HOME:-$HOME/adilqazy}
MAILBOXES=${MAILBOXES:-4}
run() { "$ZECD" --testnet --server zecrocks "$@"; }
secret() { head -c 64 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9' | head -c 43; }
# Writes a file only when the command worked, so a failed run can be repeated.
keep() { local file=$1; shift; [ -s "$file" ] || { "$@" > "$file.new" 2>> "$ROOT/init.log" && mv "$file.new" "$file"; }; }

mkdir -p "$ROOT/secrets" "$ROOT/watch"
keep "$ROOT/secrets/spend.rpc" secret
keep "$ROOT/secrets/watch.rpc" secret
[ -s "$ROOT/secrets/spend.seed" ] || rm -rf "$ROOT/spend"
keep "$ROOT/secrets/spend.seed" run --datadir "$ROOT/spend" init --wallet default

for i in $(seq 1 "$MAILBOXES"); do
  name=m$i; key=$ROOT/secrets/$name
  if [ ! -s "$key.ready" ]; then
    rm -rf "$ROOT/mailbox/$name" "$ROOT/watch/$name"
    mkdir -p "$ROOT/mailbox"
    keep "$key.birthday" bash -c "'$ZECD' --testnet --server zecrocks --datadir '$ROOT/tmp' chain-info 2>/dev/null | awk '/birthday/ {print \$NF}'"
    rm -f "$key.seed" "$key.ufvk" "$key.address"
    keep "$key.seed" run --datadir "$ROOT/mailbox/$name" init --wallet default
    keep "$key.ufvk" run --datadir "$ROOT/mailbox/$name" export-ufvk --wallet default
    keep "$key.address" "$ZECD" --testnet derive-address --ufvk "$(cat "$key.ufvk")"
    run --datadir "$ROOT/watch" init --wallet "$name" --ufvk "$(cat "$key.ufvk")" \
      --birthday "$(cat "$key.birthday")" >> "$ROOT/init.log" 2>&1
    echo ok > "$key.ready"
  fi
done

config() { # name, RPC port, health port
  cat <<TOML
network = "test"
datadir = "$ROOT/$1"
[backend]
server = "zecrocks"
[rpc]
bind = "127.0.0.1"
port = $2
user = "adilqazy"
password_file = "$ROOT/secrets/$1.rpc"
allow_duplicate_shielded_recipients = true
[keys]
age_identity = "$ROOT/$1/identity.txt"
[spend]
min_split_output_value = 100000
[health]
port = $3
TOML
}
{ config spend 18232 9233; printf '[wallets.default]\ndir = "%s"\n' "$ROOT/spend/default"; } > "$ROOT/spend/zecd.toml"
{
  echo 'default_wallet = "m1"'
  config watch 18242 9243
  for i in $(seq 1 "$MAILBOXES"); do printf '[wallets.m%s]\ndir = "%s"\n' "$i" "$ROOT/watch/m$i"; done
} > "$ROOT/watch/zecd.toml"
for name in spend watch; do
  "$ZECD" config check --conf "$ROOT/$name/zecd.toml" > "$ROOT/$name.check" 2>&1 || { cat "$ROOT/$name.check"; exit 1; }
done

# The site needs the viewing keys to publish one when its contest is finished.
{
  echo '['
  for i in $(seq 1 "$MAILBOXES"); do
    printf '  {"name": "m%s", "address": "%s", "birthday": %s, "viewingKey": "%s"}%s\n' \
      "$i" "$(cat "$ROOT/secrets/m$i.address")" "$(cat "$ROOT/secrets/m$i.birthday")" \
      "$(cat "$ROOT/secrets/m$i.ufvk")" "$([ "$i" = "$MAILBOXES" ] || echo ,)"
  done
  echo ']'
} > "$ROOT/mailboxes.json"

keep "$ROOT/spend.address" "$ZECD" --testnet --datadir "$ROOT/spend" derive-address
if [ ! -s "$ROOT/app.env" ]; then
  cat > "$ROOT/app.env" <<ENV
ZECD_SPEND_URL=http://127.0.0.1:18232
ZECD_SPEND_PASSWORD=$(cat "$ROOT/secrets/spend.rpc")
ZECD_WATCH_URL=http://127.0.0.1:18242
ZECD_WATCH_PASSWORD=$(cat "$ROOT/secrets/watch.rpc")
SPEND_ADDRESS=$(cat "$ROOT/spend.address")
MAILBOXES_FILE=$ROOT/mailboxes.json
DATA_KEY=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
PORT=3000
TRUST_PROXY=0
ENV
fi
echo "ready: $MAILBOXES mailboxes, settings for the site are in $ROOT/app.env"
echo "send testnet coins to: $(cat "$ROOT/spend.address")"
