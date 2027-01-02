# Folding the 17 fourth-level categories into chips, 2027-01-02

The tree stops at three levels. These 17 live categories sat at a fourth; each becomes a chip on its parent, its items move to the parent, and its old address redirects to the chip.

| Parent | Becomes chips | Items (finds + queue) |
|---|---|---|
| Car Parts | Body & Trim, Engine & Mechanical, Dash/Gauges/Interior, Lighting, Wheels/Hubcaps/Tires | 106 + 42 |
| Lionel | Prewar Standard, Prewar O, Postwar O | 50 + 50 |
| American Flyer | Prewar Standard, Prewar O, S Gauge | 29 + 29 |
| Watch Advertising | Rolex, Omega, TAG Heuer | 36 + 12 |
| Pens | Parker | 83 + 69 |
| Polaroid | SX-70 (existing chip) | 19 + 17 |
| Seiko | King Seiko (existing chip) | 9 + 7 |

Every item: `docs/fold-children-<parent>/moves.tsv`; summary in `dry-run.txt` beside it.
21 items get no chip because their titles don't say what they are: 5 other-brand pens filed under Parker (find and queue copy of each), and 11 in Car Parts, among them an X-Men comic and a Led Zeppelin LP that were misfiled there.

## Apply (from ~/notnew-server/app, after the site is deployed)

    PATH=/opt/homebrew/opt/node@24/bin:$PATH
    deploy/prod/with-live-db.sh --live -- bash -c 'set -e; for p in CARS_PARTS TRAINS_LIONEL TRAINS_AMERICAN_FLYER ADVERTISING_WATCHES PENS CAMERAS_POLAROID WATCHES_SEIKO; do ../tools/node_modules/.bin/tsx scripts/fold-children.ts --parent $p --apply; done'

One wrapper call on purpose: it makes one backup, and the server keeps only the last seven.

The wrapper first backs up the live database to `~/backups/notnew-pre-livecmd-<time>.dump` on the live server. The batch is `fold-<parent key in lower case>-2026-12-25`; the date is fixed in the script.

## Undo

Same command with `--undo` in place of `--apply`, then `scripts/models.ts --assign` once through the same wrapper, then revert the PR. Tested on a copy of the database: categories, finds, queue, second categories, chips and redirects all matched the original.
