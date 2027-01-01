# Category rules

Standing rules for any change to notnew's category tree: new categories,
renames, moves, merges, themes and the importer's label map.

## Follow an established taxonomy

The tree is grounded in research, not invented. Before proposing a category
or a branch, check how established collectibles taxonomies file the same
things, and follow them unless there's a stated reason not to:

1. **eBay's category tree**, the default reference (ebay.com/n/all-categories
   and its sub-pages; e.g. Collectibles › Comics › Comics & Graphic Novels).
2. Other established collectibles taxonomies where eBay is thin or odd for a
   field: auction-house departments (Heritage, Christie's, Bonhams), the big
   antiques and vintage marketplaces (1stDibs, Ruby Lane, Pamono, Chairish,
   Etsy), and the Google product taxonomy.
3. Field conventions collectors themselves use (publisher › title for comics,
   maker › model for guitars and watches).

Every proposal names the taxonomy each top-level branch follows, and says
where and why it departs from it. Record that in the proposal or commit
message, and in the category's blurb where it helps.

## The 16 parents (category map v2, 2026-12-19)

Category = what the object is. Artist, maker or brand, era, format, platform,
lens mount, conflict, style and country are filters (style chips, model chips,
search), not categories. Inside a type, makers and series nest under it
(Watches & Clocks › Wristwatches › Rolex › Submariner; Comics › Marvel › X-Men).

Art & Posters · Books, Maps & Comics · Clothing & Jewelry · Collectibles ·
Electronics · Home & Design · Militaria · Motoring · Musical Instruments ·
Photography · Records & Media · Science & Technology · Sports · Tools & Garage · Toys & Games ·
Watches & Clocks. The subs and the reasoning are in the "notnew category map v2"
doc; scripts/category-map-v2.py holds the exact tree and the word rules that placed
every find, and docs/category-map-v2/ the dry-run report.

- Bicycles sit under Motoring and Furniture under Home & Design, for now.
- Records & Media (key `MUSIC_RECORDS`, renamed 12/19) is by format first: Vinyl
  (with the genre subs under it), Tapes, CDs, VHS, Laserdisc & Film, and Music
  Memorabilia. A format sub exists once a find lands in it. Movie genre is a
  filter. Players, decks and Walkmans stay in Electronics
  (scripts/category-records-media.py).
- Music Memorabilia is by kind, checked in this order: Gold & Platinum Awards,
  Stage & Tour Used, Signed, Clothing & Tour Merch. A signed award is an award; a
  signed stage-used guitar is Stage & Tour Used. Ticket stubs, press kits and
  licensed toys stay at Music Memorabilia.
- Kenner holds what Kenner made, with its lines under it (Kenner › Star Wars). Star
  Wars toys by other makers (Palitoy, Takara, Lili Ledy, LEGO) don't go there.
- Natural History is Fossils, Minerals (with meteorites) and Taxidermy.
- Cycling is Bicycles, Components & Parts, Jerseys & Caps, Literature & Posters. A
  cycling poster's own category stays under Posters; Literature & Posters is its
  second category (scripts/category-nodes.ts).
- Tools & Garage (key `GARAGE_TOOLS`, renamed 12/19) is by trade: Woodworking
  (Planes, Saws, Chisels & Edge Tools, Braces & Drills; cooper's, wheelwright's
  and chairmaker's tools at Woodworking itself), Metalworking & Machinist,
  Automotive & Garage, Blacksmith & Farrier, Measuring & Layout, Tool Storage,
  Hardware & Locks, Catalogs & Literature. Maker, era and material are filters;
  salesman sample and miniature are tags. If it fixes, makes or measures, it's
  Tools & Garage; if it held, pumped, sold or advertised fuel or oil, it's
  Motoring › Petroliana. A vehicle-specific tool kit stays with the vehicle
  (Motoring › Parts & Automobilia; railroad locks and keys in Motoring › Rail).
  Bench gear goes with its trade. Micrometers, verniers, dial indicators, height
  and thickness gauges go to Machinist; rules, levels and squares to Measuring &
  Layout. Pocket knives go to Collectibles › Knives, and tool-brand signs and
  displays to Collectibles › Advertising & Signs. Leatherworking waits for about
  15 finds (scripts/category-tools-garage.py).
- Tiebreakers: an advertising poster is Art & Posters › Posters › Advertising; a
  pedal car or toy vehicle is Toys & Games; a WWII motorcycle is Motoring; a
  service flight jacket is Militaria, a civilian one Clothing; a signed record is
  Records › Music Memorabilia; an old radio is Electronics; a wall or mantel clock
  is Watches & Clocks.
- Parents show alphabetically in two columns of 8 (/categories and the header
  menu); a favorite of any level is pinned on top of every category dropdown.
- Retired in v2 because they were filters: Atomic Age (now a style chip), the
  Rock decades, WWI/WWII, the ceramics countries and Song dynasty, coin
  countries, Asian Art.

## Shape of the tree

- Parent › child by owner: a series or franchise sits under its publisher or
  maker (Comics › Marvel › X-Men, Guitars › Gibson › Les Paul).
- Nothing is nested under Curiosities. Curiosities (Collectibles › Curiosities)
  is only for true one-offs no other category fits, not a junk drawer.
- Three fixed levels, family › genus › species (`MAX_DEPTH` in
  src/lib/categories.ts), modelled on Watches › Rolex › Submariner. Each
  family names the axis of its genera and of their species
  (`Category.childAxis`: maker, period, genre, vertical, era, form...).
- A sub the v2 doc lists exists as soon as one find lands in it (an empty one
  waits: the site would show it as a dead end). Any other category spins off
  once 15 finds would land in it. A find's second
  categories (FindCategory) count toward the 15: a Monaco Grand Prix poster
  counts for Posters › Advertising › Automotive and for Automotive › Motorsport.
- Below 15, a category stays when it has a logical family › genus › species
  place (Watches › Breitling, Pens & Office › Parker, Comics › DC › Batman);
  otherwise its finds roll up to the deepest category that exists.
- Styles (Mid-Century, Atomic Age, Art Deco, French Provincial...) are chips, not
  categories: config/styles.json lists them and the families they apply to.
  Decades are never a category (v2 retired Records › Rock › 1960s/70s/80s).

## Category ids and old addresses

- `Category.key` is the category's fixed id. It never changes once made, so
  favorites, mutes, saved searches and logs stay attached through renames and
  moves. New keys are the parent's key plus the label (`POSTERS_ADVERTISING_AVIATION`).
  So an old key can read oddly after a rename: `AUTOMOTIVE` is Motoring,
  `HOME_DECOR` is Home & Design, `GARAGE_TOOLS` is Tools, `WATCHES` is
  Wristwatches under the new `WATCHES_CLOCKS`.
- The slug is only the address. When a category is retired or re-slugged, a
  `CategoryRedirect` row sends its old slug to where its finds went, and
  /categories/<old-slug> answers with a permanent redirect (keeping ?style= and ?model=).
- Every remap writes one `FindMove` row per find (from, to, second categories,
  rule, batch), so a batch can be reviewed or undone.

## Verified eBay paths (2026-12-16)

Checked on live eBay category pages before the family tree was applied:
Collectibles › Militaria is by conflict (WW I, WW II, Korea, Vietnam...);
Collectibles › Transportation has Automobilia, Aviation, Bicycles, Boats &
Ships, Railroadiana, Motorcycles; Collectibles › Advertising is by product
vertical (Automobiles, Food & Beverage, Gas & Oil, Hotel & Motel...); Sporting
Goods › Cycling › Vintage Cycling holds vintage bikes, apart from modern Bikes;
Music › Vinyl Records is by genre (Rock, Jazz, R&B & Soul, Reggae, Dance &
Electronica...); Comic Books & Memorabilia filters by publisher. There is no
eBay "Petroliana" node (it is Automobilia › Gas & Oil); notnew keeps
Petroliana as its own family because collectors and auction houses use it.

## Moving finds

Existing finds are remapped by deterministic rules (keywords, themes, finder
labels, maker/model patterns), dry-run first with counts, never by LLM calls
in app code. Back up the dev database before applying.

The importer is guarded the same way: config/keyword-guards.json blanks
phrases that name the wrong thing ("Super Record" is a Campagnolo groupset,
not a record) and gives weak words confirming words they need beside them
(a "ring" needs gold, silver, a stone or a size). A feed shop can name its
default category and titles to skip (config/feed-shops.json).

scripts/category-tree.py is the 2026-12-16 remap: dry run by default,
`--apply` in one transaction. Its reports are in docs/category-tree-2026-12-16/.
