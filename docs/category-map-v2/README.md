# Category map v2: dry run (2026-12-19)

`scripts/category-map-v2.py` run against the live database, nothing written.
Rerun it any time: `uv run --script scripts/category-map-v2.py` (from the app
folder with the env loaded) rewrites these files from the current data.

| File | What's in it |
|---|---|
| tree.md | The new tree with approved-find counts per parent and sub, alphabetical as the site shows it |
| moves.tsv | Every find that changes category: id, from, to, the rule that placed it, title |
| unclean.tsv | Approved finds that didn't map cleanly (see below), for review |
| redirects.tsv | Every old slug and where it will send people |
| summary.json | The numbers below, plus retired keys and folded subs |

## Numbers

- 12,399 approved finds; 2,362 change category; 0 queued items (the queue is empty).
- 194 categories become 210: 16 parents, 50 new categories, 34 retired.
- 75 redirects: 34 retired slugs, 41 renamed ones. 523 second-category links carried over.
- Atomic Age (136 finds) becomes the Atomic Age style chip: each of those finds gets
  the chip, and the find goes to what it is (lamps to Lighting, glasses to Barware...).

## Didn't map cleanly: 947 finds

| Why | Finds | What happens |
|---|---|---|
| Rule found no sub; the find stays in its parent | 409 | Toys & Games 114, Clocks 80, Tools 55, Sports 42, Militaria 39, Records 38, Art 24, Science 13, Instruments 4. They show under the parent, not a sub. |
| No type in the title (Curiosities, Asian Art, Atomic Age) | 383 | Curiosities keeps 349 (down from 538); 21 Asian Art pieces go to Art; 9 Atomic Age to Decor & Objects; 4 Transportation to Motoring. |
| Retired into its parent with no sub match | 62 | WWII 31 and WWI 11 to Militaria; Hand Tools 10 to Tools; 10 clothing pieces. |
| Clothing with no gender word | 93 | Unisex (by type where the title says one). |

## Subs that wait for a find (folded)

The doc lists them, but no find landed in them, so they aren't created yet: Golf,
Baseball, Boxing (Sports), Pedal Cars (Toys & Games), Hip Hop (Records), Telephones
(Electronics), Darkroom (Photography). Clothing type subs under 15 finds stay in
their gender. Camera makers under 15 (Rollei 14, Voigtländer 9, Zeiss Ikon 5)
fold into Cameras; their model chips move with them.
