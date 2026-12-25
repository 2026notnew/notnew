// A leaf category (only filters left) shows no category buttons; breadcrumbs lead back up.
//   npm run test:category-buttons
import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryButtons } from "../src/lib/categories.ts";

const tree = [
  { key: "WATCHES_CLOCKS", parentKey: null },
  { key: "WATCHES", parentKey: "WATCHES_CLOCKS" },
  { key: "WATCHES_ROLEX", parentKey: "WATCHES" },
  { key: "WATCHES_OMEGA", parentKey: "WATCHES" },
  { key: "CLOCKS", parentKey: "WATCHES_CLOCKS" },
];

test("a category with children shows them", () => {
  assert.deepEqual(categoryButtons(tree, "WATCHES").map((c) => c.key), ["WATCHES_ROLEX", "WATCHES_OMEGA"]);
  assert.deepEqual(categoryButtons(tree, "WATCHES_CLOCKS").map((c) => c.key), ["WATCHES", "CLOCKS"]);
});

test("a leaf shows no buttons, not its siblings", () => {
  assert.deepEqual(categoryButtons(tree, "WATCHES_ROLEX"), []);
  assert.deepEqual(categoryButtons(tree, "CLOCKS"), []);
});

test("an unknown category shows none", () => {
  assert.deepEqual(categoryButtons(tree, "NOPE"), []);
});
