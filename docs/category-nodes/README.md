# Category nodes, 2026-12-30

Script: `scripts/category-nodes.ts`. Batch: `category-nodes-2026-12-30`. Every planned move is in `dry-run.txt`.
**Nothing is applied yet.** Merging the PR changes no data; the tree changes when `--apply` is run.

## Tree

- Records & Media > Music Memorabilia (already there) > **Gold & Platinum Awards**, **Clothing & Tour Merch**, **Signed**, **Stage & Tour Used**
- Toys & Games > **Kenner** > **Star Wars**
- Collectibles > Natural History > **Fossils** (Fossils & Meteorites renamed; same key, old address redirects), **Minerals**, Taxidermy (unchanged)
- Sports > Cycling > Bicycles (already there), Components & Parts (unchanged), **Jerseys & Caps**, **Literature & Posters**

Taxonomy: eBay, from the saved copy in `config/ebay-categories.json`, which has Music Memorabilia (under Entertainment
Memorabilia; notnew keeps it in Records & Media) and Cycling > Vintage Cycling Equipment. That copy doesn't go deep enough to
show the children, Fossils or Minerals, so those follow the request and weren't checked on live eBay pages. Departures: Kenner is
a maker level above Star Wars because notnew nests a series under its maker, where eBay files by toy type; meteorites share
Minerals because the split asked for has two halves.

## Counts (dry run, 2026-12-30)

Live finds and open queue items only; rejected finds stay where they are. The script re-plans at apply time, so counts move
with the queue.

| Node | Finds moved in | Queued moved in | Finds also listed |
|---|---:|---:|---:|
| Records & Media > Music Memorabilia > Gold & Platinum Awards | 5 | 17 | 0 |
| Records & Media > Music Memorabilia > Clothing & Tour Merch | 14 | 16 | 0 |
| Records & Media > Music Memorabilia > Signed | 10 | 12 | 9 |
| Records & Media > Music Memorabilia > Stage & Tour Used | 2 | 10 | 0 |
| Toys & Games > Kenner | 9 | 0 | 0 |
| Toys & Games > Kenner > Star Wars | 31 | 18 | 0 |
| Collectibles > Natural History > Minerals | 25 | 13 | 0 |
| Sports > Cycling > Jerseys & Caps | 5 | 2 | 0 |
| Sports > Cycling > Literature & Posters | 5 | 2 | 32 |
| Collectibles > Natural History > Fossils | 11 | 2 | 0 |
| Sports > Cycling > Bicycles | 46 | 0 | 0 |
| Total | 163 | 92 | 41 |

"Also listed" finds keep their own category and get the node as a second one: cycling posters and maps, and musicians' autographs.

## Backup

`--apply` and `--undo` each run `pg_dump` to `~/notnew-server/backups/notnew-pre-category-nodes-2026-12-30-<time>.dump` first
and stop if it fails.

## Apply (from ~/notnew-server/app, after the merge is pulled)

    node ../deploy/with-env.mjs . npx tsx scripts/category-nodes.ts            # dry run, check the counts
    node ../deploy/with-env.mjs . npx tsx scripts/category-nodes.ts --apply

## Undo

    node ../deploy/with-env.mjs . npx tsx scripts/category-nodes.ts --undo

Puts back every find and queue item still where the batch put it, removes the second categories, the new nodes and the
redirect, and restores the Fossils & Meteorites name. Anything filed in a new node after the apply rolls up to its parent;
favorites and mutes of a new node are lost. Then revert the PR. Last resort: `pg_restore` the dump, which also loses everything
else written since.
