#!/usr/bin/env bash
# Installs or updates AdilQazy on a clean Ubuntu 24.04 or newer server (x86-64, 2 GB RAM).
# Run as root from the project folder:   bash deploy/install.sh olympiad.example.org
# The name must already point to this server. Caddy then gets the HTTPS certificate.
# Running it again updates the code and keeps wallets, works and records.
set -euo pipefail
DOMAIN=${1:?give the domain name, for example olympiad.example.org}
[[ $DOMAIN =~ ^[a-z0-9.-]+$ ]] || { echo "this is not a domain name: $DOMAIN" >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "only x86-64 is supported" >&2; exit 1; }
SOURCE=$(cd "$(dirname "$0")/.." && pwd)
HOME_DIR=/var/lib/adilqazy

NODE=v24.24.0
NODE_SHA=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
ZECD=0.11.0-rc1
ZECD_SHA=ec47faf897bc0a0319e21d823424e368c3a3a4f1fa345ba6cde7a33cc1c348d9

# Downloads a pinned version and refuses it if the checksum differs.
fetch() { # address, checksum, target folder
  [ -e "$3/.$2" ] && return
  local file; file=$(mktemp)
  curl -fsSL "$1" -o "$file"
  echo "$2  $file" | sha256sum -c --quiet
  rm -rf "$3"; mkdir -p "$3"
  tar -xf "$file" -C "$3" --strip-components=1 --no-same-owner
  rm "$file"; touch "$3/.$2"
}

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy curl ca-certificates xz-utils caddy
fetch "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz" "$NODE_SHA" /opt/node
fetch "https://github.com/zecrocks/zecd/releases/download/v$ZECD/zecd-$ZECD-linux-amd64.tar.gz" "$ZECD_SHA" /opt/zecd

id adilqazy > /dev/null 2>&1 || useradd --system --home-dir "$HOME_DIR" --shell /usr/sbin/nologin adilqazy
install -d -o adilqazy -g adilqazy -m 700 "$HOME_DIR"
as_app() { (cd "$HOME_DIR" && runuser -u adilqazy -- env HOME="$HOME_DIR" ADILQAZY_HOME="$HOME_DIR/wallets" "$@"); }

# Only the code is copied. Secrets and test data of the source folder stay where they are.
rm -rf /opt/adilqazy.new; mkdir -p /opt/adilqazy.new
cp -r "$SOURCE"/{apps,packages,tools,deploy,examples,package.json} /opt/adilqazy.new/
chown -R root:root /opt/adilqazy.new; chmod -R u=rwX,go=rX /opt/adilqazy.new

units=(adilqazy-spend adilqazy-watch adilqazy)
systemctl stop "${units[@]}" 2> /dev/null || true
rm -rf /opt/adilqazy; mv /opt/adilqazy.new /opt/adilqazy
as_app bash /opt/adilqazy/deploy/testnet-init.sh

unit() { # name, what it is, command, extra lines
  cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=$2
After=network-online.target
Wants=network-online.target

[Service]
User=adilqazy
WorkingDirectory=$HOME_DIR
ExecStart=$3
Restart=always
RestartSec=5
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ReadWritePaths=$HOME_DIR
${4:-}
[Install]
WantedBy=multi-user.target
UNIT
}
unit adilqazy-spend "AdilQazy wallet that writes records" "/opt/zecd/zecd --conf $HOME_DIR/wallets/spend/zecd.toml"
unit adilqazy-watch "AdilQazy wallet that only views" "/opt/zecd/zecd --conf $HOME_DIR/wallets/watch/zecd.toml"
unit adilqazy "AdilQazy site" "/opt/node/bin/node /opt/adilqazy/apps/server/src/main.js" \
"EnvironmentFile=$HOME_DIR/wallets/app.env
Environment=DATABASE=$HOME_DIR/site.sqlite
"
sed -i 's/^TRUST_PROXY=.*/TRUST_PROXY=1/' "$HOME_DIR/wallets/app.env"

cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode gzip
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:3000
}
CADDY
systemctl daemon-reload
systemctl enable --now "${units[@]}"
systemctl enable caddy; systemctl reload-or-restart caddy

for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:3000/api/status | grep -q '"tip":[0-9]'; then
    echo "AdilQazy runs. Open https://$DOMAIN"
    echo "Records need testnet coins. Send them to:"
    cat "$HOME_DIR/wallets/spend.address"
    exit 0
  fi
  sleep 2
done
echo "It did not start in two minutes. Look at: journalctl -u adilqazy -u adilqazy-watch" >&2
exit 1
