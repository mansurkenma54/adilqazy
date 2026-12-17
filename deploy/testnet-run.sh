#!/usr/bin/env bash
# Runs both daemons in the foreground. Ctrl+C stops them.
set -euo pipefail
ZECD=${ZECD:-/opt/zecd/zecd}
ROOT=${ADILQAZY_HOME:-$HOME/adilqazy}
trap 'kill $(jobs -p) 2>/dev/null; wait' EXIT INT TERM
"$ZECD" --conf "$ROOT/spend/zecd.toml" > "$ROOT/spend.log" 2>&1 &
"$ZECD" --conf "$ROOT/watch/zecd.toml" > "$ROOT/watch.log" 2>&1 &
wait -n
echo "a daemon stopped, see $ROOT/*.log" >&2
exit 1
