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

## Shape of the tree

- Parent › child by owner: a series or franchise sits under its publisher or
  maker (Comics › Marvel › X-Men, Guitars › Gibson › Les Paul).
- Nothing is nested under Curiosities. Curiosities is only the catch-all for
  finds no other category fits.
- Three fixed levels, family › genus › species (`MAX_DEPTH` in
  src/lib/categories.ts), modelled on Watches › Rolex › Submariner. Each
  family names the axis of its genera and of their species
  (`Category.childAxis`: maker, period, genre, vertical, era, form...).
- A category spins off once 15 finds would land in it. A find's second
  categories (FindCategory) count toward the 15: a Monaco Grand Prix poster
  counts for Posters › Advertising › Automotive and for Automotive › Motorsport.
- Below 15, a category stays when it has a logical family › genus › species
  place (Watches › Breitling, Pens & Office › Parker, Comics › DC › Batman);
  otherwise its finds roll up to the deepest category that exists.
- Styles (Mid-Century, Art Deco, French Provincial...) are chips, not
  categories: config/styles.json lists them and the families they apply to.
  Decades are a category axis only where collectors shop that way (Records ›
  Rock & Pop › 1980s).

## Category ids and old addresses

- `Category.key` is the category's fixed id. It never changes once made, so
  favorites, mutes, saved searches and logs stay attached through renames and
  moves. New keys are the parent's key plus the label (`POSTERS_ADVERTISING_AVIATION`).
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
