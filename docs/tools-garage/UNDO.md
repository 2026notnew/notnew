# Tools & Garage: apply and undo

Batch: `tools-garage-2026-12-19` (FindMove.batch, CategoryRedirect.batch, CategoryLog).

## Apply (after the PR is merged and pulled into the live checkout)

    cd ~/notnew-server/app
    set -a; . ../env/.env.local; set +a
    pg_dump -Fc "${DATABASE_URL%%\?*}" -f ../backups/notnew-$(date +%Y%m%d-%H%M)-pre-tools-garage.dump
    ~/.local/bin/uv run --script scripts/category-tools-garage.py            # dry run
    ~/.local/bin/uv run --script scripts/category-tools-garage.py --apply
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

## Undo (keeps everything added since)

    ~/.local/bin/uv run --script scripts/category-tools-garage.py --undo
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

The undo does the following:
- Tools gets its old name, subs, slugs, parents and blurb back.
- Every find the apply moved goes back, unless someone has moved it since. Those finds are listed and left where they are.
- Queued items go back to their old category, read from the apply's CategoryLog entry.
- Anything that reached Woodworking, Automotive & Garage, Blacksmith & Farrier or Hardware & Locks after the apply goes to Tools. Those four subs are then removed.
- The new slugs redirect to the old categories.

Tested 12/19 on a copy of the live database: apply, then undo. Categories, finds,
queue, second categories and redirects all came back identical. The only
difference is the 10 redirects the undo adds on purpose.

If nothing else has changed since, restoring the backup also works:
`pg_restore --clean --if-exists --no-owner -d "${DATABASE_URL%%\?*}" ../backups/notnew-<stamp>-pre-tools-garage.dump`

## Code

Revert the PR's merge commit. It's only this script and the docs, so reverting it doesn't change the site.
