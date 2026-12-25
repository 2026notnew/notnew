// Multi-select chips: OR inside a filter, AND across filters, toggle on click.
//   npm run test:chips
import { test } from "node:test";
import assert from "node:assert/strict";
import { chipHref, knownChips, parseChips, toggleChip } from "../src/lib/chips.ts";

test("a comma list reads as several slugs, ignoring blanks and repeats", () => {
  assert.deepEqual(parseChips("submariner,gmt-master"), ["submariner", "gmt-master"]);
  assert.deepEqual(parseChips(" submariner , ,submariner"), ["submariner"]);
  assert.deepEqual(parseChips(["a", "b,c"]), ["a", "b", "c"]);
  assert.deepEqual(parseChips(undefined), []);
  assert.deepEqual(parseChips(null), []);
});

test("an old single-value link still works", () => {
  assert.deepEqual(parseChips("mid-century"), ["mid-century"]);
});

test("unknown slugs are dropped", () => {
  assert.deepEqual(knownChips(["submariner", "nonsense"], ["submariner", "gmt-master"]), ["submariner"]);
});

test("clicking adds a chip, clicking again removes it", () => {
  assert.deepEqual(toggleChip(["submariner"], "gmt-master"), ["submariner", "gmt-master"]);
  assert.deepEqual(toggleChip(["submariner", "gmt-master"], "submariner"), ["gmt-master"]);
  assert.deepEqual(toggleChip([], "submariner"), ["submariner"]);
});

test("links keep the other filter and drop empty ones", () => {
  const base = "/categories/watches-clocks/wristwatches/rolex";
  assert.equal(chipHref(base, { model: ["submariner", "gmt-master"], style: [] }), `${base}?model=submariner,gmt-master`);
  assert.equal(chipHref(base, { model: ["submariner"], style: ["art-deco"] }), `${base}?model=submariner&style=art-deco`);
  assert.equal(chipHref(base, { model: [], style: [] }), base);
});
