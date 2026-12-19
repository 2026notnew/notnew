# Undoing category map v2

Batch name: `category-map-v2-2026-12-19` (FindMove.batch, CategoryRedirect.batch, CategoryLog detail).

## Before the apply

    cd ~/notnew-server/app
    set -a; . ../env/.env.local; set +a
    pg_dump -Fc "${DATABASE_URL%%\?*}" -f ../backups/notnew-$(date +%Y%m%d-%H%M)-pre-category-map-v2.dump
    ~/.local/bin/uv run --script scripts/category-map-v2.py            # dry run, check the numbers
    ~/.local/bin/uv run --script scripts/category-map-v2.py --apply    # one transaction
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

## Undo the data (keeps everything added since)

    createdb notnew_pre_catmap
    pg_restore -d notnew_pre_catmap --no-owner ../backups/notnew-<stamp>-pre-category-map-v2.dump
    ~/.local/bin/uv run --script scripts/category-map-v2-undo.py --pre notnew_pre_catmap           # dry run
    ~/.local/bin/uv run --script scripts/category-map-v2-undo.py --pre notnew_pre_catmap --apply
    dropdb notnew_pre_catmap
    sudo -n /bin/launchctl kickstart -k system/com.notnew.web

It puts back the old 194 categories (labels, slugs, blurbs, themes, parents), moves
each find in the batch back unless someone has moved it since (those are listed and
left alone), takes the Atomic Age chip off the finds that only got it from the
apply, and restores second categories, favorites, mutes, model chips, saved
searches, queue items, suggestions and redirects. Finds added since into a v2-only
category go to its nearest old one (Collectibles to Curiosities, Photography to
Cameras, Electronics to Hi-Fi & Audio, Watches & Clocks to Watches). v2-only
slugs redirect back to the old tree.

Tested 12/19 on a copy of the live database: apply, then undo. Every table
compared equal to live afterwards, except for the 49 v2-slug redirects the undo
adds on purpose.

## Undo the code

Revert the PR's merge commit on GitHub (or `git revert -m 1 <merge sha>`), pull
main into the live checkout (deploy/main), restart. The code change is small (two
columns read down on /categories, the Atomic Age chip, three importer labels and
one model-chip seed), and the old code runs fine on either tree.

## If nothing else has changed since

Restoring the whole backup is also fine, but it loses every find, edit, favorite
and log entry made after it:

    pg_restore --clean --if-exists --no-owner -d "${DATABASE_URL%%\?*}" ../backups/notnew-<stamp>-pre-category-map-v2.dump
