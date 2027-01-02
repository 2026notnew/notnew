#!/bin/bash
# Nightly sold / ended sweep on Minimalist against the LIVE database (through with-live-db.sh).
# Runs from Minimalist so shops see the home address, which they block less than AWS. Marks gone
# finds "Too Late" on the live rows. Starts 02:15 PT (after the 01:00-02:00 night processes) and
# is cut off after 135 minutes so it is finished before the 04:15 photo check and 04:30 dev refresh.
# Order in the run: finds viewed or clicked in the last 14 days first, then oldest check first.
# Dry run by hand:  minimalist-live-sweep.sh           (prints what it would do)
# Real run:         minimalist-live-sweep.sh --live
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
APP="${APP:-$NOTNEW_HOME/app}"
LOGS="$NOTNEW_HOME/logs"; mkdir -p "$LOGS"
cd "$APP"
export LISTING_SWEEP_MAX="${LISTING_SWEEP_MAX:-5000}"
MODE=()
[[ ${1:-} == --live ]] && MODE=(--live)
# A hung tunnel or shop must not run into the morning jobs. macOS has no `timeout` unless coreutils is
# installed (brew install coreutils gives gtimeout); without either, the 5,000 cap is the only bound.
LIMIT=()
for t in timeout gtimeout; do command -v "$t" >/dev/null && { LIMIT=("$t" 135m); break; }; done
[[ ${#LIMIT[@]} -gt 0 ]] || echo "note: no timeout/gtimeout found, the 135-minute cutoff is off"
# macOS ships bash 3.2, where an empty array under `set -u` is an error; the ${a[@]+"${a[@]}"} form is safe there.
exec ${LIMIT[@]+"${LIMIT[@]}"} ./deploy/prod/with-live-db.sh ${MODE[@]+"${MODE[@]}"} -- \
  node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/ingest.ts --check-only
