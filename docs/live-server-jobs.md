# Jobs on the live server

Cron, user `ubuntu`. The scripts are copied to `~/ops/` on the server (cron does not depend on which commit is checked out); the copies in `deploy/prod/` are the source.

| Schedule (UTC) | Script | What | Log |
|---|---|---|---|
| hourly :07 | `deploy/prod/live-import.sh` | Import `prod-inbox/` finds, write descriptions, queue | `~/logs/live-import.log` |
| 02:20 daily | `live-backup-db.sh` | `pg_dump -Fc`, mode 600 in `~/backups`, verified with `pg_restore -l`, keeps 7 `notnew-nightly-*` dumps | `~/logs/backup-db.log` |
| 09:35 daily | `live-refresh-fx.sh` | ECB rates, reprices foreign-currency finds and queue items | `~/logs/fx.log` |

Backups stay on the server for now. An off-box copy needs a private bucket prefix and a write-only credential for the server, which does not exist yet.

Restore a dump: `sudo -u postgres createdb notnew_restore && sudo -u postgres pg_restore -d notnew_restore ~/backups/<file>` (never restore over `notnew` without stopping the app and taking a fresh dump first).

Install: copy the scripts to `~/ops/`, `chmod 700`, add the two cron lines. Undo: `crontab ~/ops/crontab.before-backup-fx.20270102` restores the crontab from before these lines.
