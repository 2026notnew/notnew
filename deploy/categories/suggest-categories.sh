#!/usr/bin/env bash
# Nightly: refresh category suggestions for /admin. Creates nothing.
set -euo pipefail
HOME_DIR="${HOME:?}"
APP="$HOME_DIR/notnew-server/app"
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
LOG="$HOME_DIR/notnew-server/logs/suggest-categories.log"
cd "$APP"
node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/suggest-categories.ts >>"$LOG" 2>&1
