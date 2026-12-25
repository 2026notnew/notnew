// Search category picker: categories with results first, with counts, then the rest of the tree.
//   npm run test:search-picker
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitPicker } from "../src/lib/search.ts";

// In display order, as orderTree gives it.
const tree = [
  { key: "ART", slug: "art", parentKey: null },
  { key: "POSTERS", slug: "posters", parentKey: "ART" },
  { key: "POSTERS_ADS", slug: "advertising", parentKey: "POSTERS" },
  { key: "WATCHES_CLOCKS", slug: "watches-clocks", parentKey: null },
  { key: "WATCHES", slug: "wristwatches", parentKey: "WATCHES_CLOCKS" },
  { key: "WATCHES_ROLEX", slug: "rolex", parentKey: "WATCHES" },
  { key: "TOOLS", slug: "tools", parentKey: null },
];

test("categories with results come first, ancestors included, counts roll up", () => {
  const { withResults } = splitPicker(tree, new Map([["WATCHES_ROLEX", 15], ["POSTERS_ADS", 2]]));
  assert.deepEqual(withResults.map((c) => [c.slug, c.depth, c.count]), [
    ["art", 0, 2],
    ["posters", 1, 2],
    ["advertising", 2, 2],
    ["watches-clocks", 0, 15],
    ["wristwatches", 1, 15],
    ["rolex", 2, 15],
  ]);
});

test("the rest is every other category, once, in tree order", () => {
  const { withResults, rest } = splitPicker(tree, new Map([["WATCHES_ROLEX", 15]]));
  assert.deepEqual(rest.map((c) => c.slug), ["art", "posters", "advertising", "tools"]);
  assert.equal(withResults.length + rest.length, tree.length);
});

test("no results means everything is in the rest", () => {
  const { withResults, rest } = splitPicker(tree, new Map());
  assert.equal(withResults.length, 0);
  assert.equal(rest.length, tree.length);
});

test("counts for a category no longer in the tree are ignored", () => {
  const { withResults } = splitPicker(tree, new Map([["GONE", 5]]));
  assert.equal(withResults.length, 0);
});
