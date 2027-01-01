#!/bin/bash
# Live-server side: pull new finds-*.json from s3://BUCKET/prod-inbox/ and queue them as PENDING
# with the existing importer (scripts/import-finds.ts: dedupe, moderation rules, rejects log).
# Nothing is published; a moderator approves in /admin/queue. Run hourly from cron/systemd on the
# live server. Needs PROD_INBOX_BUCKET and read access to prod-inbox/ (see docs/prod-source-of-truth.md).
set -euo pipefail
APP="${APP:-$HOME/notnew}"; WORK="${WORK:-$HOME/inbox}"
mkdir -p "$WORK/done"
exec 9>"$WORK/.lock"; flock -n 9 || { echo "another import is running"; exit 0; }
set -a; source "$APP/.env.local"; set +a
cd "$APP"
new="$(node deploy/inbox/s3-inbox.mjs --dest "$WORK" --skip "$WORK/done" --bucket "${PROD_INBOX_BUCKET:?}" --prefix prod-inbox/)"
[[ -n $new ]] && echo "pulled: $(echo "$new" | tr '\n' ' ')"
[[ $(find "$WORK" -maxdepth 1 -name 'finds-*.json' | wc -l) -gt 0 ]] || { echo "nothing new"; exit 0; }
# Descriptions: import-finds.ts writes them at the end of the run when ANTHROPIC_API_KEY is in .env.local
# (same truthfulness checks as Minimalist); without the key it leaves them for a later run.
TSX="${TSX:-$HOME/tools/node_modules/.bin/tsx}"
[[ -x $TSX ]] || TSX="npx tsx"
exec $TSX scripts/import-finds.ts --inbox "$WORK"
