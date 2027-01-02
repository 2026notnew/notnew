#!/usr/bin/env bash
# Nightly dump of the live database, run by cron on the live server as ubuntu.
# Keeps the newest KEEP dumps named notnew-nightly-*; the hand-made
# notnew-pre-*/notnew-aws-* dumps are never pruned by this script.
set -euo pipefail
umask 077
DIR="${BACKUP_DIR:-$HOME/backups}"
KEEP="${KEEP:-7}"
MIN_FREE_GB="${MIN_FREE_GB:-5}"
DB="${DB_NAME:-notnew}"
log() { echo "$(date -u '+%F %T') backup: $*"; }

mkdir -p "$DIR"
chmod 700 "$DIR"

# A full disk would take the site down with it, so refuse to start low.
free=$(df --output=avail -BG "$DIR" | tail -1 | tr -dc '0-9')
if (( free < MIN_FREE_GB )); then log "FAILED only ${free}G free, need ${MIN_FREE_GB}G"; exit 1; fi

out="$DIR/notnew-nightly-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$out.partial"' EXIT
sudo -n -u postgres pg_dump -Fc -d "$DB" >"$out.partial"

# pg_restore -l reads the whole table of contents, which catches a truncated file.
tables=$(pg_restore -l "$out.partial" | grep -c 'TABLE DATA' || true)
if (( tables < 10 )); then log "FAILED dump has only $tables table-data entries"; exit 1; fi

mv "$out.partial" "$out"
log "ok $(basename "$out") $(du -h "$out" | cut -f1), $tables tables"

ls -1t "$DIR"/notnew-nightly-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f -- "$old"; log "pruned $(basename "$old")"
done
