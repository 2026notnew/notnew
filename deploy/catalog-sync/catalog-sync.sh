#!/usr/bin/env bash
# Catalog push: Minimalist DB -> AWS server. Usage: catalog-sync.sh --dry-run | --apply
set -euo pipefail
MODE="${1:---dry-run}"
HERE="$(cd "$(dirname "$0")" && pwd)"
KEY="${AWS_SSH_KEY:-$HOME/notnew-server/aws-copy/notnew-aws.pem}"
HOST="${AWS_HOST:-ubuntu@18.246.158.186}"
CTL=/tmp/nncs-ctl
SSH=(ssh -i "$KEY" -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ControlMaster=auto -o ControlPath=$CTL -o ControlPersist=20m "$HOST")
LOGDIR="$HOME/notnew-server/logs/catalog-sync"; mkdir -p "$LOGDIR"
TS=$(date -u +%Y%m%dT%H%M%SZ)
START_UTC=$(date -u +"%Y-%m-%d %H:%M:%S")
DBURL=$(grep '^DATABASE_URL' "$HOME/notnew-server/app/.env.local" | cut -d= -f2- | tr -d '"' | sed 's/?.*//')
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/postgresql@18/bin:$PATH
log(){ echo "[$(date -u +%FT%TZ)] $*"; }
retry(){ for i in 1 2 3 4 5 6; do "$@" && return 0; sleep 8; done; return 1; }
rsql(){ "${SSH[@]}" "sudo -u postgres psql -d notnew -v ON_ERROR_STOP=1 $*"; }

log "mode $MODE"
retry "${SSH[@]}" true || { log "cannot reach AWS"; exit 2; }

# 1. migrations must match
diff <(psql "$DBURL" -Atc "select migration_name from _prisma_migrations where finished_at is not null order by 1") \
     <("${SSH[@]}" 'sudo -u postgres psql -d notnew -Atc "select migration_name from _prisma_migrations where finished_at is not null order by 1"') \
  || { log "MIGRATIONS DIFFER - refusing"; exit 3; }
log "migrations match"

# 3. stage
TABLES=(Category CategoryModel Theme CategoryRedirect ShopPlace GeoCache FxRate SourceHealth Find FindCategory FindPrice FindRevision FindMove QueueItem CategoryLog ModerationLog)
rsql -c "'drop schema if exists sync_stage cascade; create schema sync_stage;'" >/dev/null
stage_table(){ # name, select-sql (on Minimalist), table
  local t="$1" sel="$2"
  rsql -c "'create table sync_stage.\"$t\" (like public.\"$t\");'" >/dev/null
  local cols
  cols=$(psql "$DBURL" -Atc "select string_agg(format('%I',column_name),',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='$t'")
  psql "$DBURL" -q -c "\\copy ($sel) to stdout" | "${SSH[@]}" "sudo -u postgres psql -d notnew -v ON_ERROR_STOP=1 -q -c '\\copy sync_stage.\"$t\" ($cols) from stdin'"
}
for t in "${TABLES[@]}"; do
  case "$t" in
    Find) sel="select * from \"Find\" where kind='FIND'";;
    FindCategory|FindPrice|FindRevision|FindMove) sel="select x.* from \"$t\" x join \"Find\" f on f.id=x.\"findId\" where f.kind='FIND'";;
    QueueItem) sel="select * from \"QueueItem\"";;
    *) sel="select * from \"$t\"";;
  esac
  stage_table "$t" "$sel"
  log "staged $t"
done
# users referenced by staged finds (insert-if-missing later)
rsql -c "'create table sync_stage.\"User\" (like public.\"User\");'" >/dev/null
ucols=$(psql "$DBURL" -Atc "select string_agg(format('%I',column_name),',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='User'")
psql "$DBURL" -q -c "\\copy (select * from \"User\" where id in (select \"submittedBy\" from \"Find\" where kind='FIND')) to stdout" | "${SSH[@]}" "sudo -u postgres psql -d notnew -v ON_ERROR_STOP=1 -q -c '\\copy sync_stage.\"User\" ($ucols) from stdin'"
# queue items pointing at a SavedSearch that does not exist on AWS -> null
rsql -c "'update sync_stage.\"QueueItem\" q set \"searchId\"=null where \"searchId\" is not null and not exists (select 1 from public.\"SavedSearch\" s where s.id=q.\"searchId\");'" >/dev/null

# 3b. safety gates (refuse to apply; dry-run only reports)
MARKER_FILE="$LOGDIR/last-success"
MARKER=${CS_MARKER_OVERRIDE:-$(cat "$MARKER_FILE" 2>/dev/null || echo "2027-01-01 21:08:17")}
STRICT=${CS_GATE_STRICT_TEST:-0}
G=$("${SSH[@]}" "sudo -u postgres psql -d notnew -At -F'|' -v ON_ERROR_STOP=1 -v marker='$MARKER' -v strict=$STRICT -f -" < "$HERE/gates.sql")
PUBDRIFT=${G%%|*}; MODLOG=${G##*|}
log "gates: published-on-AWS-not-on-Minimalist (excluding sold/unavailable drift)=$PUBDRIFT; AWS-only moderation rows since $MARKER=$MODLOG"
GATE_FAIL=""
[ "$PUBDRIFT" != "0" ] && GATE_FAIL="$GATE_FAIL pubdrift=$PUBDRIFT"
[ "$MODLOG" != "0" ] && GATE_FAIL="$GATE_FAIL modlog_newer=$MODLOG"
if [ -n "$GATE_FAIL" ]; then
  echo "[$(date -u +%FT%TZ)] GATE FAILED:$GATE_FAIL (mode $MODE); nothing applied" | tee -a "$LOGDIR/sync-$TS-gate-fail.txt"
  if [ "$MODE" = "--apply" ]; then rsql -c "'drop schema if exists sync_stage cascade;'" >/dev/null; exit 4; fi
fi

# 2. backup (apply only)
if [ "$MODE" = "--apply" ]; then
  "${SSH[@]}" "mkdir -p ~/backups && f=\$HOME/backups/notnew-aws-pre-sync-$TS.dump && sudo -u postgres pg_dump -Fc notnew > \$f && test \$(stat -c %s \$f) -gt 1000000 && pg_restore --list \$f >/dev/null && ls -1t ~/backups/notnew-aws-pre-sync-*.dump | tail -n +8 | xargs -r rm -f && ls -lh \$f"
fi

# 4. report / apply
REPORT="$LOGDIR/sync-$TS-${MODE#--}.txt"
{
  "${SSH[@]}" "sudo -u postgres psql -d notnew -v ON_ERROR_STOP=1 -q" < "$HERE/preflight.sql"
  if [ "$MODE" = "--apply" ]; then APPLY=1; else APPLY=0; fi
  "${SSH[@]}" "sudo -u postgres psql -d notnew -v ON_ERROR_STOP=1 -q -v apply=$APPLY" < "$HERE/catalog-sync.sql"
} 2>&1 | tee "$REPORT"
rsql -c "'drop schema if exists sync_stage cascade;'" >/dev/null
if [ "$MODE" = "--apply" ]; then echo "$START_UTC" > "$MARKER_FILE"; fi
log "done; report $REPORT"
