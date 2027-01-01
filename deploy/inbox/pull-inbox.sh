#!/bin/bash
# Pull new daily finds files from S3 into ~/notnew-server/inbox and queue them
# (scripts/import-finds.ts). Run hourly by launchd (com.notnew.pull-inbox).
#
#   pull-inbox.sh                   real run
#   pull-inbox.sh --dry-run         copy new files to a temp folder and run the
#                                   importer with --dry-run (nothing queued or moved)
#   pull-inbox.sh --from-dir DIR    read files from a local folder instead of S3
#
# Settings come from env/inbox.env, written by tools/aws-inbox-setup.sh:
# INBOX_BUCKET, AWS_REGION and AWS_PROFILE (which ~/.aws profile reads the bucket).
set -euo pipefail

NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
APP="$NOTNEW_HOME/app"
INBOX="$NOTNEW_HOME/inbox"
LOGS="$NOTNEW_HOME/logs"
NODE="${NODE:-/opt/homebrew/opt/node@24/bin/node}"
TSX="$NOTNEW_HOME/tools/node_modules/.bin/tsx"
HERE="$APP/deploy/inbox"
# tsx starts with "#!/usr/bin/env node"; make that the node@24 the web service runs on.
export PATH="${NODE%/*}:$PATH"

dry=0
from_dir=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) dry=1 ;;
    --from-dir) from_dir="${2:?--from-dir needs a folder}"; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

mkdir -p "$INBOX/done" "$LOGS"
exec > >(tee -a "$LOGS/pull-inbox.log") 2>&1
stamp() { date '+%Y-%m-%d %H:%M:%S'; }

lock="$NOTNEW_HOME/.pull-inbox.lock"
if ! mkdir "$lock" 2>/dev/null; then
  echo "$(stamp) another pull is running; skipping"
  exit 0
fi
tmp=""
cleanup() {
  rmdir "$lock" 2>/dev/null || true
  if [[ -n $tmp ]]; then rm -rf "$tmp"; fi
  return 0
}
trap cleanup EXIT

source_args=()
if [[ -n $from_dir ]]; then
  source_args=(--from-dir "$from_dir")
else
  if [[ ! -r $NOTNEW_HOME/env/inbox.env ]]; then
    echo "$(stamp) not set up yet: run ~/notnew-server/tools/aws-inbox-setup.sh"
    exit 0
  fi
  set -a
  # shellcheck disable=SC1091
  source "$NOTNEW_HOME/env/inbox.env"
  set +a
  source_args=(--bucket "${INBOX_BUCKET:?INBOX_BUCKET missing from env/inbox.env}" --prefix inbox/)
fi

dest="$INBOX"
importer_args=()
if [[ $dry == 1 ]]; then
  tmp="$(mktemp -d)"
  dest="$tmp"
  importer_args=(--dry-run --inbox "$tmp")
fi

new="$("$NODE" "$HERE/s3-inbox.mjs" --dest "$dest" --skip "$INBOX" --skip "$INBOX/done" "${source_args[@]}")"
waiting="$(find "$dest" -maxdepth 1 -name 'finds-*.json' | wc -l | tr -d ' ')"

if [[ $waiting == 0 ]]; then
  echo "$(stamp) nothing new"
  exit 0
fi
[[ -n $new ]] && echo "$(stamp) pulled: $(echo "$new" | tr '\n' ' ')"
# Copy the new files to the live site's inbox too. Best effort: a failed upload is logged and
# never stops the local import; the next run retries because --keep leaves the files in place.
if [[ $dry == 0 && -z $from_dir && -r $NOTNEW_HOME/env/prod-inbox.env ]]; then
  "$APP/deploy/prod/push-finds.sh" --keep || echo "$(stamp) WARNING: upload to live inbox failed; will retry next run"
fi
echo "$(stamp) importing $waiting file(s)$([[ $dry == 1 ]] && echo ' (dry run)')"
cd "$APP"
"$NODE" "$NOTNEW_HOME/deploy/with-env.mjs" "$APP" "$TSX" scripts/import-finds.ts ${importer_args[@]+"${importer_args[@]}"}
