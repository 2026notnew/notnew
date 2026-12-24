import { test } from "node:test";
import assert from "node:assert/strict";
import { priceChange, shownDrop } from "../src/lib/price-history.ts";

test("price change: same currency, real moves only", () => {
  assert.equal(priceChange({ amount: 450, currency: "GBP" }, { amount: 395, currency: "gbp" }), "drop");
  assert.equal(priceChange({ amount: 450, currency: "USD" }, { amount: 495, currency: "USD" }), "rise");
  assert.equal(priceChange({ amount: 450, currency: "USD" }, { amount: 445, currency: "USD" }), null, "under 3%");
  assert.equal(priceChange({ amount: 20, currency: "USD" }, { amount: 19.5, currency: "USD" }), null, "under a unit");
  assert.equal(priceChange({ amount: 450, currency: "GBP" }, { amount: 560, currency: "USD" }), null, "currency changed");
  assert.equal(priceChange({ amount: 2197, currency: "USD" }, { amount: 219.7, currency: "USD" }), null, "a misread decimal");
  assert.equal(priceChange({ amount: 900, currency: "EUR" }, { amount: 1_000_000, currency: "EUR" }), null, "price-on-request dummy");
  assert.equal(priceChange(null, { amount: 1, currency: "USD" }), null);
});

test("price drop shows for 30 days while the price stays lower", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const at = new Date("2026-12-10T12:00:00Z");
  assert.equal(shownDrop({ price: 400, priceWas: 450, priceDroppedAt: at }, now), 450);
  assert.equal(shownDrop({ price: 400, priceWas: 450, priceDroppedAt: new Date("2026-11-01T00:00:00Z") }, now), null);
  assert.equal(shownDrop({ price: 460, priceWas: 450, priceDroppedAt: at }, now), null);
  assert.equal(shownDrop({ price: 400, priceWas: null, priceDroppedAt: null }, now), null);
});
