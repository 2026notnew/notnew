#!/bin/bash
# OPTIONAL FALLBACK. The nightly sold / ended sweep normally runs from Minimalist against live
# (deploy/prod/minimalist-live-sweep.sh), because shops block the AWS address more than the home one.
# This runs the same sweep ON the live server (scripts/ingest.ts --check-only). Do not schedule both.
set -euo pipefail
APP="${APP:-$HOME/notnew}"; WORK="${WORK:-$HOME/sweep}"
mkdir -p "$WORK"
exec 9>"$WORK/.lock"; flock -n 9 || { echo "another sweep is running"; exit 0; }
set -a; source "$APP/.env.local"; set +a
# Live is bigger than the old 500 a day; the source gaps in check.ts keep it polite.
export LISTING_SWEEP_MAX="${LISTING_SWEEP_MAX:-5000}"
cd "$APP"
# The Chrome-like retry for shops that refuse Node's fetch needs uv; without it those shops just answer "unknown".
[[ -x "${UV_BIN:-$HOME/.local/bin/uv}" ]] || echo "note: uv not found, shops that refuse plain fetch will show no answer"
TSX="${TSX:-$HOME/tools/node_modules/.bin/tsx}"
[[ -x $TSX ]] || TSX="npx tsx"
log="$WORK/sweep-$(date +%F).log"
$TSX scripts/ingest.ts --check-only 2>&1 | tee "$log"
find "$WORK" -name 'sweep-*.log' -mtime +14 -delete
