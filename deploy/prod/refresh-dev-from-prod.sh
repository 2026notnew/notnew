#!/bin/bash
# Minimalist: replace the local dev database with a scrubbed copy of the live one.
#   refresh-dev-from-prod.sh [--dry-run]
# 1. pg_dump -Fc on the live server (over ssh, streamed, nothing left on the server)
# 2. restore into a NEW database notnew_refresh (the running dev DB is untouched)
# 3. deploy/prod/scrub-dev.sql on that copy; abort if any verification count is non-zero
# 4. swap: rename notnew -> notnew_prev_<date>, notnew_refresh -> notnew (keeps the last 3 _prev)
# Never run against prod: the scrub is applied only to the local copy.
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
HOST="${PROD_HOST:-ubuntu@18.246.158.186}"; KEY="${PROD_KEY:-$NOTNEW_HOME/aws-copy/notnew-aws.pem}"
export PATH="/opt/homebrew/opt/postgresql@18/bin:/opt/homebrew/bin:$PATH"
HERE="$(cd "$(dirname "$0")" && pwd)"
dry=0; [[ "${1:-}" == "--dry-run" ]] && dry=1
if [[ $dry == 1 ]]; then echo "would dump $HOST, restore to notnew_refresh, scrub, verify, swap"; exit 0; fi
DEV_ADMIN="postgresql://localhost/postgres"
dropdb --if-exists -h localhost notnew_refresh; createdb -h localhost notnew_refresh
for i in 1 2 3 4 5; do
  ssh -i "$KEY" -o ConnectTimeout=20 "$HOST" "sudo -u postgres pg_dump -Fc -d notnew" > "$NOTNEW_HOME/backups/prod-refresh.dump" && break
  echo "ssh attempt $i failed"; sleep 20
done
pg_restore --no-owner -h localhost -d notnew_refresh "$NOTNEW_HOME/backups/prod-refresh.dump"
# Dev can run code that live has not deployed yet. Apply the checkout's pending migrations to the copy
# before the swap, or the dev app would meet a schema older than its code.
( cd "$NOTNEW_HOME/app" && node ../deploy/with-env.mjs . sh -c \
  'DATABASE_URL="$(printf %s "$DATABASE_URL" | sed "s#/notnew\$#/notnew_refresh#")" npx prisma migrate deploy' ) >&2
out="$(psql -h localhost -d notnew_refresh -At -F'|' -f "$HERE/scrub-dev.sql" | tail -4)"
echo "$out"
echo "$out" | awk -F'|' '$2!=0{bad=1} END{exit bad}' || { echo "scrub verification failed; dev DB not touched"; exit 1; }
stamp=$(date +%Y%m%d_%H%M)
psql -h localhost -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='notnew'" >/dev/null
psql -h localhost -d postgres -c "alter database notnew rename to notnew_prev_$stamp"
psql -h localhost -d postgres -c "alter database notnew_refresh rename to notnew"
for old in $(psql -h localhost -d postgres -Atc "select datname from pg_database where datname like 'notnew_prev_%' order by 1 desc offset 3"); do dropdb -h localhost "$old"; done
rm -f "$NOTNEW_HOME/backups/prod-refresh.dump"
echo "dev DB refreshed from prod at $(date -u +%FT%TZ)"
