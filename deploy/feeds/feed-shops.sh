#!/usr/bin/env bash
# Nightly: read shops' product feeds (scripts/feed-shops.ts), then queue what
# they found with the regular importer (scripts/import-finds.ts) as AUTOMATED.
# Runs at 1:30, clear of the 11:05-18:05 hourly inbox loader.
set -euo pipefail
HOME_DIR="${HOME:?}"
APP="$HOME_DIR/notnew-server/app"
FEEDS="$HOME_DIR/notnew-server/inbox-feeds"
LOG="$HOME_DIR/notnew-server/logs/feed-shops.log"
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
mkdir -p "$FEEDS" "${LOG%/*}"
lock="$HOME_DIR/notnew-server/.feed-shops.lock"
if ! mkdir "$lock" 2>/dev/null; then
  echo "$(date '+%F %T') another feed run is going; skipping" >>"$LOG"
  exit 0
fi
trap 'rmdir "$lock"' EXIT
cd "$APP"
# Exchange rates first, so tonight's imports and every foreign price use today's.
node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/refresh-fx.ts >>"$HOME_DIR/notnew-server/logs/fx.log" 2>&1 ||
  echo "$(date '+%F %T') fx refresh failed; keeping yesterday's rates" >>"$LOG"
node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/feed-shops.ts --out "$FEEDS" >>"$LOG" 2>&1
if compgen -G "$FEEDS/finds-*.json" >/dev/null; then
  # Copy to the live site first (best effort; never stops the local import, retried tomorrow night).
  "$APP/deploy/prod/push-finds.sh" --keep --dir "$FEEDS" >>"$LOG" 2>&1 ||
    echo "$(date '+%F %T') WARNING: upload of feed finds to the live inbox failed" >>"$LOG"
  node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/import-finds.ts --inbox "$FEEDS" >>"$LOG" 2>&1
fi
# Model chips (Rolex > Submariner) for anything the day's imports, moves and edits missed.
node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/models.ts --assign >>"$LOG" 2>&1 || true
