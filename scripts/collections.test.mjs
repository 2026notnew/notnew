// The four dynamic collections: ranking, fallback and config.
//   npm run test:collections
import { test } from "node:test";
import assert from "node:assert/strict";
import { COLLECTIONS, MIN_RANKED, collectionBySlug, rankTallies, withFallback } from "../src/lib/collections.ts";

const d = (day) => new Date(`2027-01-${String(day).padStart(2, "0")}T00:00:00Z`);

test("most activity first, ties to the latest activity, zero counts left out", () => {
  const ids = rankTallies([
    { id: "a", n: 2, last: d(5) },
    { id: "b", n: 5, last: d(1) },
    { id: "c", n: 2, last: d(9) },
    { id: "z", n: 0, last: d(9) },
  ]);
  assert.deepEqual(ids, ["b", "c", "a"]);
});

test("a full list is left alone", () => {
  const ranked = Array.from({ length: MIN_RANKED }, (_, i) => `r${i}`);
  const r = withFallback(ranked, ["n1", "n2"], 48);
  assert.equal(r.thin, false);
  assert.deepEqual(r.ids, ranked);
});

test("a thin list keeps its ranked finds first, then the newest without repeats", () => {
  const r = withFallback(["a", "b"], ["b", "n1", "n2", "a", "n3"], 4);
  assert.equal(r.thin, true);
  assert.deepEqual(r.ids, ["a", "b", "n1", "n2"]);
});

test("no activity at all falls back to the newest", () => {
  const r = withFallback([], ["n1", "n2"], 48);
  assert.equal(r.thin, true);
  assert.deepEqual(r.ids, ["n1", "n2"]);
});

test("four collections with unique slugs, labels and descriptions", () => {
  assert.equal(COLLECTIONS.length, 4);
  for (const k of ["slug", "label", "meta"]) assert.equal(new Set(COLLECTIONS.map((c) => c[k])).size, 4);
  for (const c of COLLECTIONS) assert.ok(c.meta.length <= 160, c.slug);
  assert.equal(collectionBySlug("just-in")?.basis, "new");
  assert.equal(collectionBySlug("nope"), undefined);
});
