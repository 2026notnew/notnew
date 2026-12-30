// Chip row names per category, inherited down the tree.
//   node --import ./scripts/ts-resolve.mjs --test scripts/filter-labels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterLabel } from "../src/lib/filter-labels.ts";

const labels = {
  POSTERS: { Maker: "Artist", Subject: "Band" },
  POSTERS_ROCK: { Model: "Collection", Subject: "Act" },
};

test("a category's own label wins over an ancestor's", () => {
  assert.equal(filterLabel("POSTERS_ROCK", ["ART", "POSTERS"], "Subject", labels), "Act");
});
test("an unset key is inherited from the nearest ancestor", () => {
  assert.equal(filterLabel("POSTERS_ROCK", ["ART", "POSTERS"], "Maker", labels), "Artist");
  assert.equal(filterLabel("POSTERS_FILM", ["ART", "POSTERS"], "Subject", labels), "Band");
});
test("no override anywhere shows the key itself", () => {
  assert.equal(filterLabel("WATCHES_ROLEX", ["WATCHES_CLOCKS", "WATCHES"], "Model", labels), "Model");
});
test("the shipped config labels Music posters Collection / Subject / Artist", () => {
  assert.equal(filterLabel("POSTERS_ROCK", ["ART", "POSTERS"], "Model"), "Collection");
  assert.equal(filterLabel("POSTERS_ROCK", ["ART", "POSTERS"], "Subject"), "Subject");
  assert.equal(filterLabel("POSTERS_ROCK", ["ART", "POSTERS"], "Maker"), "Artist");
});
