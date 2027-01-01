#!/bin/bash
# Minimalist side of the cutover: upload finder output (finds-*.json) to the private S3 inbox
# the live server reads. Nothing is imported here and the local DB is not touched.
#   push-finds.sh [--dry-run] [--keep]   (--keep: leave files in the inbox; pull-inbox.sh uses it)
# Settings from env/prod-inbox.env: PROD_INBOX_BUCKET, AWS_REGION, AWS_PROFILE (a profile that may
# only PutObject under prod-inbox/). Files move to inbox/sent/ after a verified upload.
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
INBOX="$NOTNEW_HOME/inbox"; SENT="$INBOX/sent"
NODE="${NODE:-/opt/homebrew/opt/node@24/bin/node}"
dry=0; keep=0
for a in "$@"; do [[ $a == --dry-run ]] && dry=1; [[ $a == --keep ]] && keep=1; done
[[ -r $NOTNEW_HOME/env/prod-inbox.env ]] || { echo "not set up: env/prod-inbox.env missing"; exit 0; }
set -a; source "$NOTNEW_HOME/env/prod-inbox.env"; set +a
mkdir -p "$SENT"
cd "$NOTNEW_HOME/app"
exec "$NODE" deploy/prod/push-finds.mjs --dir "$INBOX" --sent "$SENT" --bucket "${PROD_INBOX_BUCKET:?}" --prefix prod-inbox/ $([[ $dry == 1 ]] && echo --dry-run) $([[ $keep == 1 ]] && echo --keep)
