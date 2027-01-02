#!/bin/bash
# Live-server side: the nightly sold / ended sweep against the live database
# (scripts/ingest.ts --check-only: auction end times, then a listing check of every
# live find due one, finds people viewed lately first, up to LISTING_SWEEP_MAX).
# Marks gone finds "Too Late" on the live rows. Run nightly from cron/systemd on the
# live server, e.g. 02:30 Pacific. Not run on Minimalist: live is the source of truth.
set -euo pipefail
APP="${APP:-$HOME/notnew}"; WORK="${WORK:-$HOME/sweep}"
mkdir -p "$WORK"
exec 9>"$WORK/.lock"; flock -n 9 || { echo "another sweep is running"; exit 0; }
set -a; source "$APP/.env.local"; set +a
# Live is bigger than the old 500 a day; the source gaps in check.ts keep it polite.
export LISTING_SWEEP_MAX="${LISTING_SWEEP_MAX:-3000}"
cd "$APP"
# The Chrome-like retry for shops that refuse Node's fetch needs uv; without it those shops just answer "unknown".
[[ -x "${UV_BIN:-$HOME/.local/bin/uv}" ]] || echo "note: uv not found, shops that refuse plain fetch will show no answer"
TSX="${TSX:-$HOME/tools/node_modules/.bin/tsx}"
[[ -x $TSX ]] || TSX="npx tsx"
log="$WORK/sweep-$(date +%F).log"
$TSX scripts/ingest.ts --check-only 2>&1 | tee "$log"
find "$WORK" -name 'sweep-*.log' -mtime +14 -delete
