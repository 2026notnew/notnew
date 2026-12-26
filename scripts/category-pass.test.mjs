import test from "node:test";
import assert from "node:assert/strict";
import { categoryPassRoute } from "../src/lib/category-pass.ts";
import { CATS, RULES, RENAMES } from "../src/lib/category-pass-rules.ts";

const all = new Set([...CATS.map((c) => c.key), ...RULES.flatMap((r) => [r.to, ...r.from])]);

test("a Vespa in Motorcycles goes to the Vespa category", () => {
  const v = categoryPassRoute("MOTORCYCLES", "1965 Vespa GS 160 scooter", all);
  assert.equal(v.category, "MOTORCYCLES_VESPA");
  assert.ok(v.rule);
});

test("a Porsche in Cars goes to Porsche, a plain car stays", () => {
  assert.equal(categoryPassRoute("CARS", "Porsche 911 owner's pack", all).category, "CARS_PORSCHE");
  assert.deepEqual(categoryPassRoute("CARS", "Dealer showroom lamp", all), { category: "CARS", rule: null });
});

test("a wrench in Garage Tools goes to Wrenches, and Sockets/Ratchets/Pliers are not categories", () => {
  const v = categoryPassRoute("GARAGE_TOOLS", "Snap-on adjustable wrench 12 inch", all);
  assert.match(v.category, /WRENCHES$/);
  const labels = CATS.map((c) => c.label);
  for (const held of ["Sockets", "Ratchets", "Pliers"]) assert.ok(!labels.includes(held), held);
});

test("a rule never moves a find out of a category it does not read", () => {
  assert.equal(categoryPassRoute("POSTERS", "Vespa advertising poster", all).rule?.startsWith("misfile") ?? false, false);
});

test("a missing target category leaves the find alone", () => {
  const v = categoryPassRoute("MOTORCYCLES", "Vespa GS", new Set(["MOTORCYCLES"]));
  assert.deepEqual(v, { category: "MOTORCYCLES", rule: null });
});

test("nothing is deleted or rolled up: only the three approved renames, nothing under Curiosities", () => {
  assert.equal(RENAMES.length, 3);
  assert.ok(!CATS.some((c) => c.parentKey === "CURIOSITIES"));
});
