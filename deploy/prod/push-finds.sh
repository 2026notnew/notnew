#!/bin/bash
# Minimalist side of the cutover: upload finder output (finds-*.json) to the private S3 inbox
# the live server reads. Nothing is imported here and the local DB is not touched.
#   push-finds.sh [--dry-run] [--keep] [--dir FOLDER]
#     --keep  leave files where they are (callers that import locally afterwards use it)
#     --dir   upload FOLDER instead of ~/notnew-server/inbox (e.g. inbox-feeds); never moves files when --keep
# Settings from env/prod-inbox.env: PROD_INBOX_BUCKET, AWS_REGION and the write-only access key pair
# (notnew-prod-inbox-writer: PutObject under prod-inbox/ only). Files move to inbox/sent/ after a verified upload.
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
INBOX="$NOTNEW_HOME/inbox"
NODE="${NODE:-/opt/homebrew/opt/node@24/bin/node}"
dry=0; keep=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) dry=1 ;;
    --keep) keep=1 ;;
    --dir) INBOX="${2:?--dir needs a folder}"; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
SENT="$INBOX/sent"
[[ -r $NOTNEW_HOME/env/prod-inbox.env ]] || { echo "not set up: env/prod-inbox.env missing"; exit 0; }
# pull-inbox.sh runs with AWS_PROFILE set for reading the Duet inbox, and the SDK prefers a profile over
# the key pair: without this the upload used the wrong identity.
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_SESSION_TOKEN
set -a; source "$NOTNEW_HOME/env/prod-inbox.env"; set +a
mkdir -p "$SENT"
cd "$NOTNEW_HOME/app"
exec "$NODE" deploy/prod/push-finds.mjs --dir "$INBOX" --sent "$SENT" --bucket "${PROD_INBOX_BUCKET:?}" --prefix prod-inbox/ $([[ $dry == 1 ]] && echo --dry-run) $([[ $keep == 1 ]] && echo --keep)
