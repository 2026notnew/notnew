# Records & Media: apply and undo

Batch: `records-media-2026-12-19` (FindMove.batch, CategoryRedirect.batch, CategoryLog).

## Apply (after the PR is merged and pulled into the live checkout)

    cd ~/notnew-server/app
    set -a; . ../env/.env.local; set +a
    pg_dump -Fc "${DATABASE_URL%%\?*}" -f ../backups/notnew-$(date +%Y%m%d-%H%M)-pre-records-media.dump
    ~/.local/bin/uv run --script scripts/category-records-media.py            # dry run
    ~/.local/bin/uv run --script scripts/category-records-media.py --apply
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

## Undo (keeps everything added since)

    ~/.local/bin/uv run --script scripts/category-records-media.py --undo
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

Records gets its old name, slug, blurb and genre subs back. The 40 finds the apply
moved go back unless someone has moved them since. Anything that reached Vinyl, CDs
or another format sub after the apply goes to Records itself, and those subs are
removed. The new slugs (records-media, vinyl, cds...) redirect to Records.

Tested 12/19 on a copy of the live database: apply, then undo. Categories, finds
and second categories came back identical. The only difference is the redirects
the undo adds on purpose.

If nothing else has changed since, restoring the backup also works:
`pg_restore --clean --if-exists --no-owner -d "${DATABASE_URL%%\?*}" ../backups/notnew-<stamp>-pre-records-media.dump`

## Code

Revert the PR's merge commit, pull main into deploy/main and restart. The code is
only this script and the docs, so reverting it doesn't change the site.
