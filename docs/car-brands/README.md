# Car brands, 2027-01-02

Script: `scripts/car-brands.ts`. Rules: `src/lib/car-brands.ts`, shared with the importer. Batch: `car-brands-2027-01-02`.
Every planned change is in `dry-run.txt`. **Nothing is applied yet.** Merging changes no data; the tree changes when `--apply` is run.

## What it does

- Adds 35 brands under Motoring & Transportation > Cars, next to Porsche, Ford and Chevrolet.
- Moves whole cars into their brand. The make has to come first in the title, so a 1965 Elva with a BMW engine stays in Cars.
- Brochures, badges, parts, art and dealer items keep their category and are listed in the brand too, all 38 of them.
- The importer applies the same rules to new finds. Until the brands exist on the site it changes nothing.

Left out: license plates ("Ford Model A Year" is a plate, not a Ford), car posters, motorsport memorabilia, and makes with fewer than
about five listings (Lotus, Mini, Morgan, Datsun and others stay in Cars). Triumph cars use `/categories/triumph-cars`, because the
motorcycles already have `/categories/triumph`.

## Counts (read-only dry run against the live site, 2027-01-02)

The script plans again when it is applied, so the counts move with the queue.

| Brand | Live cars moved in | Queued cars moved in | Also listed |
|---|---:|---:|---:|
| Porsche (already there) | 39 | 0 | 127 |
| Ford (already there) | 3 | 0 | 56 |
| Chevrolet (already there) | 2 | 0 | 42 |
| Alfa Romeo | 20 | 0 | 22 |
| Aston Martin | 1 | 0 | 5 |
| Austin-Healey | 15 | 0 | 2 |
| Bentley | 4 | 0 | 12 |
| BMW | 5 | 0 | 13 |
| Bugatti | 1 | 0 | 16 |
| Buick | 6 | 0 | 14 |
| Cadillac | 6 | 0 | 19 |
| Chrysler | 3 | 0 | 9 |
| Citroën | 11 | 0 | 0 |
| Dodge | 4 | 0 | 5 |
| Ferrari | 4 | 0 | 155 |
| Fiat | 5 | 0 | 2 |
| GMC | 5 | 0 | 2 |
| Jaguar | 24 | 0 | 9 |
| Jeep & Willys | 5 | 0 | 5 |
| Lamborghini | 0 | 0 | 13 |
| Lancia | 15 | 0 | 3 |
| Land Rover | 6 | 0 | 12 |
| Lincoln | 0 | 0 | 4 |
| Maserati | 3 | 0 | 12 |
| Mercedes-Benz | 34 | 0 | 35 |
| Mercury | 0 | 0 | 6 |
| MG | 25 | 0 | 7 |
| Oldsmobile | 3 | 0 | 13 |
| Packard | 0 | 0 | 18 |
| Plymouth | 5 | 0 | 10 |
| Pontiac | 7 | 0 | 11 |
| Renault | 2 | 0 | 5 |
| Rolls-Royce | 6 | 0 | 17 |
| Shelby & Cobra | 0 | 0 | 6 |
| Toyota | 5 | 0 | 1 |
| Triumph | 15 | 0 | 5 |
| Volkswagen | 16 | 0 | 23 |
| Volvo | 0 | 0 | 7 |
| Total | 305 | 0 | 723 |

## Apply (from ~/notnew-server/app, after the merge is pulled)

    PATH=/opt/homebrew/opt/node@24/bin:$PATH
    deploy/prod/with-live-db.sh --live -- ../tools/node_modules/.bin/tsx scripts/car-brands.ts            # dry run
    deploy/prod/with-live-db.sh --live -- ../tools/node_modules/.bin/tsx scripts/car-brands.ts --apply

Don't run it while an import is running. The wrapper first saves the live database to `~/backups/notnew-pre-livecmd-<time>.dump` on the
live server. New finds follow the rules once the live server has the merged code (`git merge --ff-only origin/main` in `~/notnew`).

## Undo

    deploy/prod/with-live-db.sh --live -- ../tools/node_modules/.bin/tsx scripts/car-brands.ts --undo

Puts every car back where it was, removes the extra listings and the 35 brands. Cars filed in a brand after the apply go back to Cars.
Favorites and mutes of a new brand are lost. Revert the PR as well, or the brands' rules stay in the importer (harmless: without the
brands they do nothing for the 35, but still sort Porsche, Ford and Chevrolet). Last resort: `pg_restore` the dump, which also loses
everything written since.

Tested on a copy of the database: apply, a second apply (refused), undo. After the undo, finds, queue, listings and categories matched the original.
