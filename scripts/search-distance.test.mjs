// "Anywhere" and "Any distance" never apply a distance limit; the form and the filter agree.
//   npm run test:search-distance
import { test } from "node:test";
import assert from "node:assert/strict";
import { followKey, parseSearch } from "../src/lib/search.ts";

const parse = (p, d) => parseSearch(p, "US", d);

test("the form's own submit with Any distance and a home place filters nothing by distance", () => {
  const f = parse({ q: "rolex gmt", region: "", within: "any", near: "94118" });
  assert.equal(f.near, "");
  assert.equal(f.within, 0);
  assert.equal(followKey(f), "q=rolex+gmt");
});

test("a search that names no distance and no place has no distance limit", () => {
  const f = parse({ q: "rolex gmt" }, { within: 50 });
  assert.equal(f.near, "");
  assert.equal(f.within, 0);
});

test("choosing a radius applies it, whatever the saved default", () => {
  const f = parse({ q: "rolex", within: "500", near: "94118" }, { within: 50 });
  assert.equal(f.near, "94118");
  assert.equal(f.within, 500);
});

test("an older link with a place and no distance keeps the default radius", () => {
  assert.equal(parse({ near: "oakland" }).within, 50);
  assert.equal(parse({ near: "oakland" }, { within: 100 }).within, 100);
});

test("Nearest first with a place asks for a distance", () => {
  const f = parse({ sort: "nearest", within: "any", near: "94118" });
  assert.equal(f.near, "94118");
  assert.equal(f.within, 50);
  assert.equal(f.sort, "nearest");
});

test("Nearest first without a place falls back to Best", () => {
  assert.equal(parse({ sort: "nearest", within: "any" }).sort, "relevant");
});

test("a followed search with a place keeps its place and radius", () => {
  const f = parse({ q: "gibson", near: "oakland", within: "25" });
  assert.equal(followKey(f), "q=gibson&near=oakland&within=25");
});
