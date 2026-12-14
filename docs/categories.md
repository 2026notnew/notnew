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
- At most three levels (`MAX_DEPTH` in src/lib/categories.ts).
- A new category needs at least 15 finds that would land in it.

## Moving finds

Existing finds are remapped by deterministic rules (keywords, themes, finder
labels, maker/model patterns), dry-run first with counts, never by LLM calls
in app code. Back up the dev database before applying.
