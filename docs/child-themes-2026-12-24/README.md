# Themes for subcategories that had none (24 Dec)

Follow-up to the 17 Dec category audit (`docs/category-audit-2026-12-17/`). A subcategory with no theme can't receive items automatically: the importer and `refile-themed` route an item down into a child only by matching the child's theme keywords, so items stall in the parent.

## What's in here

- `config/child-themes.json`: themes for 33 subcategories, pruned from the audit's `draft-child-themes.json`.
- `scripts/theme-children.ts`: the dry run lists exactly what would move. `--apply` adds the themes and moves those items. `--undo` reverses an apply.
- `scripts/move-items.ts` with `strays.tsv`: 9 hand-checked moves, for items the new keywords would send to the wrong place.
- `refile-dry-run.txt`: the full dry run, 555 items by destination.

## Pruning from the 17 Dec draft

- **Dropped 27 draft keys:** 15 categories no longer exist (Ceramics and Clothing children, the Records decades, WWI/WWII, Mirrors, Silver) and 12 already have a theme.
- **Left out Posters › Advertising:** the existing theme of that name, "advertising posters", includes a bare "poster" and would pull in every poster.
- **Maps:** Maps & Globes › Antique Maps gets "engraved maps", because "antique maps" is the parent's theme.
- **Phrases instead of bare words.** From Curiosities every theme competes, so a bare word steals items across the whole catalog:
  - no bare rock, pop, jazz, soul, house, chair, table, cabinet, map, globe, desk, visit, insert or "window card";
  - genres need "lp", "album" or a label name ("blue note", "motown").
- **Specific before general:** the Lounge Chairs, Sofas, Side Tables and Shelving themes are listed ahead of Seating, Tables and Storage, so an Egg chair lands in Lounge Chairs.
- **Cars:** "convertible" dropped (it caught a French "canapé convertible" sofa); "hot rod" dropped (it caught T-shirts and club jackets).

## Dry run, 24 Dec

555 items move (finds and queue): Cars 128, Table & Desk Lamps 123, Ceiling & Chandeliers 65, Antique Maps 56, Political posters 31, Exhibitions 30, Storage 22, Pumps & Globes 16, Film posters 11, and smaller groups. I read every line, and the strays are in `strays.tsv`.

Accepted as is: gas pump plates, a pump-nozzle clipboard and a gas-pump novelty phone go to Pumps & Globes.

Tested end to end on a throwaway copy of the database:
- strays then `--apply`: 9 and 546 moved, 33 themed;
- `refile-themed` afterwards showed its existing backlog (361) and nothing new;
- `--undo` moved all 546 back and restored the 171 themes.

## Not covered

78 more subcategories have no theme. Most came from the 19–20 Dec reorganisation, which filed items with one-off scripts:
- Tools & Garage subs, Car Parts, the Automobilia children;
- Records genres beyond these five, clothing, clocks, photography, toys, Watch Advertising.

New items aimed at their parents will stall there until they get themes too.
