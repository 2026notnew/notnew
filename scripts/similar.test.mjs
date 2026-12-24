import { test } from "node:test";
import assert from "node:assert/strict";
import { likeness, rankAlike, titleWords } from "../src/lib/similar.ts";

const base = { category: "WATCHES_ROLEX", model: "submariner", styles: [], subcategories: [], eraTag: "1970s", score: 0 };
const me = { ...base, id: "me", title: "Vintage Rolex Submariner 5513 meters first", price: 12000 };

test("title words leave out filler and short numbers", () => {
  assert.deepEqual([...titleWords("Vintage Rolex Submariner 5513, circa 1970 — 40 mm")].sort(), ["1970", "5513", "rolex", "submariner"]);
});

test("same model, era and price range beat the same category alone", () => {
  const twin = { ...base, id: "twin", title: "Rolex Submariner 5513 matte dial", price: 11000 };
  const cousin = { ...base, id: "cousin", model: "datejust", eraTag: "1990s", title: "Rolex Datejust 16234", price: 5000 };
  const far = { ...base, id: "far", model: null, eraTag: null, title: "Rolex box and papers", price: 300, category: "WATCHES" };
  assert.ok(likeness(me, twin) > likeness(me, cousin));
  assert.ok(likeness(me, cousin) > likeness(me, far));
  assert.deepEqual(rankAlike(me, [far, me, cousin, twin], 2).map((x) => x.id), ["twin", "cousin"]);
});

test("ties go to the better-liked find", () => {
  const a = { ...base, id: "a", title: "x", price: null, score: 1 };
  const b = { ...base, id: "b", title: "x", price: null, score: 9 };
  assert.deepEqual(rankAlike(me, [a, b]).map((x) => x.id), ["b", "a"]);
});
