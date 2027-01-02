#!/usr/bin/env bash
# The lean finder's daily run: read the shops (scripts/lean-finds.ts), then send the finds file to the
# live site's inbox, where the hourly import queues it for a moderator. Nothing here asks a question,
# so launchd can run it. Settings and shops: config/lean-finder.json. See docs/lean-finder.md.
#   lean-finds.sh             real run: writes finder/lean/out and uploads
#   lean-finds.sh --dry-run   writes finder/lean/dry and sends nothing
set -euo pipefail
export NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
export PATH="/opt/homebrew/opt/node@24/bin:/usr/bin:/bin:/usr/sbin:/sbin"
# APP can point at a worktree to try a branch; env files always come from the main checkout.
APP="${APP:-$NOTNEW_HOME/app}"
WORK="$NOTNEW_HOME/finder/lean"
LOG="$NOTNEW_HOME/logs/lean-finds.log"
mkdir -p "$WORK/out" "${LOG%/*}"
exec > >(tee -a "$LOG") 2>&1

lock="$WORK/.lock"
# A run takes a few minutes; a lock hours old was left by a crash or a restart.
if [[ -d $lock && -n $(find "$lock" -maxdepth 0 -mmin +180) ]]; then rmdir "$lock"; fi
if ! mkdir "$lock" 2>/dev/null; then
  echo "$(date '+%F %T') another lean finder run is going; skipping"
  exit 0
fi
trap 'rmdir "$lock" 2>/dev/null || true' EXIT

# Other finders' files, so their finds aren't repeated. Never waits for a password.
GIT_TERMINAL_PROMPT=0 git -C "$NOTNEW_HOME/inbox-repo" -c http.lowSpeedLimit=100 -c http.lowSpeedTime=30 pull --quiet --ff-only </dev/null ||
  echo "$(date '+%F %T') WARNING: inbox repo not refreshed; checking against the copy from last time"

run() { node "$NOTNEW_HOME/deploy/with-env.mjs" "$NOTNEW_HOME/app" "$NOTNEW_HOME/tools/node_modules/.bin/tsx" "$APP/scripts/lean-finds.ts" "$@" </dev/null; }
if [[ ${1:-} == --dry-run ]]; then
  run
  exit 0
fi
[[ $# -eq 0 ]] || { echo "unknown option: $1" >&2; exit 2; }
run --out "$WORK/out" --save
# A file that fails to upload stays in out/ and goes with the next run.
"$APP/deploy/prod/push-finds.sh" --dir "$WORK/out"
