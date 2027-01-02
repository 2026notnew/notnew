#!/bin/bash
# Run one command on Minimalist against the LIVE database, through an SSH tunnel.
#   with-live-db.sh [--live] [--no-tunnel-test] -- COMMAND [ARGS...]
# Without --live it only prints what it would do (a dry run: nothing connects, nothing runs).
# With --live it
#   1. takes a pg_dump backup on the live server (~/backups/notnew-pre-livecmd-<UTC>.dump, mode 600, last 7 kept),
#   2. opens a tunnel 127.0.0.1:15432 -> live Postgres (closed when the command ends),
#   3. runs COMMAND with DATABASE_URL pointing at the tunnel (real env wins over .env.local, see with-env.mjs).
# Use it for scripts that fetch dealer pages from Minimalist's address but must change live rows, e.g.
#   with-live-db.sh --live -- node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/ingest.ts --check-only
# Run it from ~/notnew-server/app. Secrets are read from files and never printed.
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
HOST="${PROD_HOST:-ubuntu@18.246.158.186}"; KEY="${PROD_KEY:-$NOTNEW_HOME/aws-copy/notnew-aws.pem}"
PORT="${LIVE_DB_PORT:-15432}"
live=0
while [[ $# -gt 0 && $1 != -- ]]; do
  case "$1" in --live) live=1 ;; *) echo "unknown option: $1" >&2; exit 2 ;; esac
  shift
done
[[ ${1:-} == -- ]] || { echo "usage: with-live-db.sh [--live] -- COMMAND [ARGS...]" >&2; exit 2; }
shift
[[ $# -gt 0 ]] || { echo "no command given" >&2; exit 2; }

if [[ $live == 0 ]]; then
  echo "DRY RUN: would back up the live DB, open a tunnel on 127.0.0.1:$PORT, then run against LIVE:"
  echo "  $*"
  echo "add --live to do it"
  exit 0
fi

# One SSH connection carries everything (tunnel, backup, the command's queries): the home gateway's intrusion
# prevention blocked this address on 2027-01-02 after a burst of short SSH sessions looked like a port scan.
ctl=$(mktemp -u /tmp/nn-live-db.XXXXXX)
trap 'ssh -S "$ctl" -O exit "$HOST" >/dev/null 2>&1 || true' EXIT
for i in 1 2 3; do
  ssh -i "$KEY" -f -N -M -S "$ctl" -o ConnectTimeout=25 -o ServerAliveInterval=20 -o ExitOnForwardFailure=yes \
    -L "127.0.0.1:$PORT:127.0.0.1:5432" "$HOST" 2>/dev/null && break
  [[ $i == 3 ]] && { echo "cannot reach the live server" >&2; exit 1; }
  sleep 60
done
SSH=(ssh -S "$ctl" -o ControlMaster=no "$HOST")
stamp=$(date -u +%Y%m%dT%H%M%SZ)
"${SSH[@]}" "umask 077; sudo -u postgres pg_dump -Fc -d notnew > ~/backups/notnew-pre-livecmd-$stamp.dump && ls -1t ~/backups/notnew-pre-livecmd-*.dump | tail -n +8 | xargs -r rm -f"
echo "backup taken: notnew-pre-livecmd-$stamp.dump"
pw=$(tr -d '\r\n' < "$NOTNEW_HOME/aws-copy/dbpw.txt")
export DATABASE_URL="postgresql://notnew:${pw}@127.0.0.1:$PORT/notnew"
echo "running against LIVE: $*"
"$@"
