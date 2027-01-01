#!/bin/sh
# Nightly data checks on Minimalist. Read-only: use a Postgres role with SELECT only
# (CREATE ROLE notnew_ro LOGIN PASSWORD '...'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO notnew_ro;)
# and put DATABASE_URL_RO in ~/notnew-server/env/.env.local. Emails staff@notnew.com (STAFF_MAIL_TO) only when
# there is a new problem since the last run (needs MAIL_PROVIDER=ses; otherwise writes email-preview.txt).
set -e
APP=${APP:-$HOME/notnew-server/app}
OUT=${OUT:-$HOME/notnew-server/logs/data-checks/$(date +%Y-%m-%d)}
cd "$APP"
set -a; . "$HOME/notnew-server/env/.env.local"; set +a
DATABASE_URL="$DATABASE_URL_RO" SITE_URL="http://10.0.10.110:3000" \
  node --import ./scripts/ts-resolve.mjs tests/data/run.mjs \
  --out "$OUT" --email "${STAFF_MAIL_TO:-staff@notnew.com}" --state "$HOME/notnew-server/logs/data-checks/state.json" || true
