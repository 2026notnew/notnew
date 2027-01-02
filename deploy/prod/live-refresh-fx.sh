#!/usr/bin/env bash
# Daily ECB exchange rates for the live database, run by cron on the live server.
# scripts/refresh-fx.ts stores the rates and reprices foreign-currency finds and
# queue items; it is one HTTP request plus a few thousand row updates.
set -euo pipefail
APP="${APP:-$HOME/notnew}"
TSX="${TSX:-$HOME/tools/node_modules/.bin/tsx}"
[[ -x $TSX ]] || TSX="npx tsx"
# One run at a time.
exec 9>"$HOME/.fx.lock"; flock -n 9 || { echo "$(date -u '+%F %T') fx: another run is going"; exit 0; }
set -a; source "$APP/.env.local"; set +a
cd "$APP"
echo "$(date -u '+%F %T') fx: start"
$TSX scripts/refresh-fx.ts "$@"
echo "$(date -u '+%F %T') fx: done"
