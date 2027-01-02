#!/bin/bash
# Live-server side: pull new finds-*.json from s3://BUCKET/prod-inbox/ and queue them as PENDING
# with the existing importer (scripts/import-finds.ts: dedupe, moderation rules, rejects log).
# Nothing is published; a moderator approves in /admin/queue. Run hourly from cron/systemd on the
# live server. Needs PROD_INBOX_BUCKET and read access to prod-inbox/ (see docs/prod-source-of-truth.md).
set -euo pipefail
APP="${APP:-$HOME/notnew}"; WORK="${WORK:-$HOME/inbox}"
mkdir -p "$WORK/done"
exec 9>"$WORK/.lock"; flock -n 9 || { echo "another import is running"; exit 0; }
# .env.local holds the media-writer key under the same names, so keep the caller's inbox-reader key for the pull.
reader_id="${AWS_ACCESS_KEY_ID:-}"; reader_secret="${AWS_SECRET_ACCESS_KEY:-}"
set -a; source "$APP/.env.local"; set +a
reader_id="${reader_id:-${AWS_ACCESS_KEY_ID:-}}"; reader_secret="${reader_secret:-${AWS_SECRET_ACCESS_KEY:-}}"
cd "$APP"
new="$(AWS_ACCESS_KEY_ID="$reader_id" AWS_SECRET_ACCESS_KEY="$reader_secret" node deploy/inbox/s3-inbox.mjs --dest "$WORK" --skip "$WORK/done" --bucket "${PROD_INBOX_BUCKET:?}" --prefix prod-inbox/)"
[[ -n $new ]] && echo "pulled: $(echo "$new" | tr '\n' ' ')"
[[ $(find "$WORK" -maxdepth 1 -name 'finds-*.json' | wc -l) -gt 0 ]] || { echo "nothing new"; exit 0; }
# Descriptions: import-finds.ts writes them at the end of the run when ANTHROPIC_API_KEY is in .env.local
# (same truthfulness checks as Minimalist); without the key it leaves them for a later run.
# The lean finder sends about 1,000 finds a day in one file, and descriptions are only written when a
# file arrives, so one run must cover them all. A batch still unfinished at the wait limit is thrown
# away and paid for again, so allow a big one more time than the default 90 minutes.
export DESCRIBE_PER_RUN="${DESCRIBE_PER_RUN:-2000}" DESCRIBE_BATCH_WAIT_MIN="${DESCRIBE_BATCH_WAIT_MIN:-240}"
TSX="${TSX:-$HOME/tools/node_modules/.bin/tsx}"
[[ -x $TSX ]] || TSX="npx tsx"
exec $TSX scripts/import-finds.ts --inbox "$WORK"
