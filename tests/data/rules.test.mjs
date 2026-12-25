// Routing and price rules the nightly data checks use.
//   npm run test:data-rules
import { test } from "node:test";
import assert from "node:assert/strict";
import { bareIndianInMotorcycles, priceGlitch, toyInMotoring } from "./rules.ts";

test("toys under Motoring are flagged, promo models are not", () => {
  const p = ["motoring", "cars"];
  assert.equal(toyInMotoring("Vintage Tinplate Toy Car", p), true);
  assert.equal(toyInMotoring("Dinky Toys Jaguar", p), true);
  assert.equal(toyInMotoring("1960 Ford dealer promo model", p), false);
  assert.equal(toyInMotoring("Toyota Land Cruiser brochure", p), false);
  assert.equal(toyInMotoring("Tin toy racer", ["toys-games", "toy-cars"]), false);
});

test("bare Indian in Motorcycles needs motorcycle context", () => {
  const p = ["motoring", "motorcycles-mopeds"];
  assert.equal(bareIndianInMotorcycles("Indian head hood ornament", p), true);
  assert.equal(bareIndianInMotorcycles("Indian Chief 1947 headlight", p), false);
  assert.equal(bareIndianInMotorcycles("Indian Scout motorcycle", p), false);
  assert.equal(bareIndianInMotorcycles("Indian blanket", ["home-design"]), false);
});

test("price glitches", () => {
  const ok = { price: 450, priceAmount: 450, priceWas: null };
  assert.equal(priceGlitch(ok), null);
  assert.ok(priceGlitch({ ...ok, price: 0 }));
  assert.ok(priceGlitch({ ...ok, price: 1_082_801, priceAmount: 1_000_000 }));
  assert.ok(priceGlitch({ price: null, priceAmount: 100, priceWas: null }));
  assert.ok(priceGlitch({ ...ok, priceWas: 300 }));
  assert.equal(priceGlitch({ price: null, priceAmount: null, priceWas: null }), null);
});
