# Second pass on Curiosities and Decorative Objects: proposed, not applied

Dry run of `scripts/catchall-second-pass.py`, 2026-12-16, against the live
database (read-only). It uses fixed word rules on titles and only targets
categories that already exist in the PR #12 tree. Nothing has been moved.

| | now | would move | would stay |
|---|---|---|---|
| Curiosities | 128 approved finds + 33 queued items | 125 | 36 |
| Home & Decor › Decorative Objects | 115 approved finds | 68 | 47 |

Full lists: `moves.tsv` (one row per item, with its rule) and `leftovers.tsv`.

## Biggest proposed moves

Curiosities:
- Automotive › Cars 19: dated cars, e.g. 1913 Wolseley, 1923 Silver Ghost, 1954 Hudson Italia
- Books & Paper › Ephemera 15: 8 New Yorker covers, Dutch royal portrait cards, airmail covers
- Watches 11: Lange, Dufour, MB&F, Haldimann, Urban Jürgensen, Franck Muller, Ulysse Nardin, Piaget, Bulgari.
  These go to the Watches family itself because none of these makers has 15 finds yet.
- Automotive › Motorcycles & Scooters 9 · Tools & Workshop › Hand Tools 7 · Film & TV 6 (storyboards)
- Art › Asian Art 6 · Art › Tribal & Folk Art 5 · Scientific Instruments 5 · smaller groups below 5

Decorative Objects:
- Home & Decor › Tableware & Barware 16 (trays, decanters, Guzzini/Alessi serveware, bottle openers)
- Art › Asian Art 10 (cloisonné, snuff bottles, Qing lacquer, Joseon guardians)
- Advertising › Food & Drink 4 (branded soda and milk bottles) · Lighting 4 (wall lights) · Toys & Games 4
- Furniture 7 in all: plan chest, coffer, locker, Il Tavolo, Rivadossi bedroom set, plant stand, Sacco
  (these probably arrived here from the old Design/Antiques buckets)

## Needs your call

1. **Approve the moves** (or strike any rows in `moves.tsv`). Rules I'm least sure of:
   suanpan abacus → Asian Art (could be Scientific Instruments); "Rare antique wood carving"
   → Tribal & Folk Art; wooden pram and hand cart, and the bird-cage automaton → Toys & Games;
   Japanese paper lantern → Asian Art rather than Lighting.
2. **Kitchenalia has 19 finds** (9 in Curiosities, 10 in Decorative Objects: molds, egg beater,
   rolling pin, coffee grinder, ladle and spoon racks, mangle, clothes iron, juicer...). That is
   over the 15-find spin-off line. eBay files these under Collectibles › Kitchen & Home. Proposed:
   a new Home & Decor › Kitchenalia genus. It hasn't been created.
3. Smaller groups under 15, left in place: Luggage & Travel 7, Umbrella & coat stands 7 (they
   look right in Decorative Objects), Holiday & Seasonal 6, Tobacciana 4, still banks 2.
4. **Fox Factory dropper seatpost**: a modern bike part in Curiosities. Reject it?
5. 38 items match no rule and stay where they are (fob seal, music box, Grand Tour obelisks,
   bookends, candleholders, sleds, a 1949 television, a traffic light...).

To apply: add an `--apply` path that writes FindMove rows under a new batch (as
category-tree.py does), and back up the database first.
