# Category audit, 17 Dec 2026

Scope: 8,271 approved finds and 2,419 queued items, after the same-day remap of 581 items that had fallen into Curiosities and Clothing.
Read-only so far. Script: `scripts/audit-categories.ts`.

## 1. Why things get misfiled

The importer files an item by, in order:
1. the finder's category, if it is a Category key or an exact label;
2. keyword rules;
3. Curiosities;
4. theme keywords (`routeToThemed`), which also push items down into child categories.

Two weaknesses follow from that.

**69 child categories have no theme.** Nothing can route into them automatically. Examples: Signs, Cars, Automobilia, Motorsport, Petroliana, WWI, WWII, all the Posters children, Antique Maps, Globes, Pens, Hand Tools, Space Exploration and every Records genre. Items stall in the parent:

| Parent | Queued items held | Approved finds held |
|---|---|---|
| Posters | 228 | 97 |
| Tools & Workshop | 208 | 81 |
| Maps & Globes | 131 | 60 |
| Automotive | 89 | 40 |
| Militaria | 57 | 58 |

**Some theme keywords are too loose.** These are cross-tree false hits, counted across the whole catalog:

| Keyword (theme) | Hits | What it wrongly catches |
|---|---|---|
| porcelain (ceramics) | 46 | porcelain signs |
| japanese (japanese art) | 40 | Japanese record pressings, watches |
| cap (clothing) | 30 | cap badges, cap guns, gas tank caps |
| jacket (clothing) | 30 | motorcycle and racing jackets |
| globe (antique maps) | 27 | lantern globes, gas pump globes |
| lamp, pendant, lamps (lighting) | 43 | mostly right, but outranks Atomic Age |
| map (antique maps) | 21 | posters, Underground maps |
| cabinet (furniture) | 18 | Cabinet Maker's planes, arcade cabinets |
| head (amps) | 16 | anything with a "head" |
| dress (clothing) | 14 | dress watches, dress rings, dress swords |
| belt buckle (clothing) | 11 | militaria buckles, a buckle knife |
| pedal (amps) | 10 | pedal cars |
| diver (nautical) | 10 | diver's watches |
| jersey (clothing) | 9 | the island |
| martin (guitars) | 6 | people named Martin |
| bass (guitars) | 5 | fishing lures |
| atlas (maps) | 5 | Atlas Comics, Atlas tires |
| horn (natural history) | 5 | brand names |
| hat (clothing) | 5 | hard hats |

## 2. Proposed fixes (not applied)

1. **Tighten the loose keywords.**
   - Use multi-word phrases: "baseball cap", "flat cap", "denim jacket", "leather jacket", "wedding dress", "terrestrial globe", "guitar amp head", "effects pedal", "martin guitar", "bass guitar".
   - Add guards in `config/keyword-guards.json` for "porcelain sign", "cap badge", "cap gun", "dress watch", "lantern globe", "pump globe", "cabinet maker".
2. **Give the 69 theme-less children keywords**, so items route down. Then run `refile-themed` dry-runs per parent: Posters, Tools, Maps, Automotive and Militaria first.
3. **Apply `moves.tsv`:** 92 hand-checked misfiles, for example a Patek Philippe in Guitars, RAF goggles in Amps, porcelain oil signs in Ceramics, pinball and arcade cabinets in Furniture, Apollo signed lithographs in Prints, Heddon lures in Amps.

## 3. Structure notes

- **Few direct items:** Home & Decor holds 2 finds directly, Musical Instruments 1, Transportation 0. That's fine as parents.
- **Collector niches (12/17):** Tiki & Hawaiiana, Atomic Age, Knives, Shaving.
- **Overlap to decide on:**
  - Atomic Age overlaps with Lighting and Furniture, which also fire on MCM lamps and chairs.
  - Atomic Age reintroduces the Mid-Century category that was retired into a style tag on 12/14.

## Files

- `moves.tsv`: the 92 proposed moves (kind, id, title, from, to, keys).
- `suspects-raw.json`: all 1,111 items a leave-one-out word-frequency check flags as unlike their category, for later passes. The suggested targets in it are noisy.

## Applied 17 Dec, 09:00

- **`moves.tsv` applied:** 92 items, plus 22 linked queue rows.
  - Backup: `~/notnew-server/backups/notnew-pre-audit-moves-20261217-0858.dump`.
  - Each update was filtered on the old category, so reverting means swapping `from_key` and `to_key`.
- **`config/keyword-guards.json`:**
  - Added "not" phrases: porcelain signs, cap badges and cap guns, gas caps, dress watches and swords, lantern and pump globes, cabinet maker, pedal car, hard hat, Atlas Comics and tires, diver watches, New Jersey.
  - Added "confirm" lists for cap, jacket, boots, dress, hat, jersey, belt buckle, japanese, globe, head, pedal, diver, martin, bass, atlas, horn, shell, australia, pendant, vase and porcelain.
  - Previous version: `keyword-guards.before.json`.
  - Tests pass: listings 87/87, sourcing 28/28.
  - Cross-tree keyword conflicts fell from 762 to 538. What remains is mostly kimono/haori → Japanese Art, lamps in Atomic Age, and "map"/"lithograph".
- **Not applied:** `draft-child-themes.json`, the proposed keywords for 60 of the 69 theme-less subcategories. Several words in it are still loose ("insert", "crown", "mark", "iron", "table", the bare years for WWI/WWII and the Records decades). It needs a pass and a refile dry run before it goes in.
