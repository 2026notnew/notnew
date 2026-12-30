import test from "node:test";
import assert from "node:assert/strict";
import { reportsHideListing, newSellerLimit } from "../src/lib/listing-trust.ts";

test("two different members reporting a scam pull a listing back", () => {
  const r = reportsHideListing([{ userId: "a", reason: "SCAM" }, { userId: "b", reason: "PROHIBITED" }]);
  assert.equal(r.hide, true);
  assert.match(r.reason, /^RPT: reported by 2 members \(SCAM, PROHIBITED\)$/);
});

test("one member reporting twice is one voice", () => {
  assert.equal(reportsHideListing([{ userId: "a", reason: "SCAM" }, { userId: "a", reason: "SPAM" }]).hide, false);
  assert.equal(reportsHideListing([{ userId: "a", reason: "SCAM" }]).hide, false);
});

test("wrong category, sold and other reports never hide a listing", () => {
  const flags = ["WRONG_CATEGORY", "ALREADY_SOLD", "OTHER", "NOT_VINTAGE"].flatMap((reason) => ["a", "b", "c"].map((userId) => ({ userId, reason })));
  assert.equal(reportsHideListing(flags).hide, false);
  assert.equal(reportsHideListing([]).hide, false);
  // two serious from different people still count among noise
  assert.equal(reportsHideListing([...flags, { userId: "x", reason: "SPAM" }, { userId: "y", reason: "SPAM" }]).hide, true);
});

const now = new Date("2026-12-30T12:00:00Z");
const days = (n) => new Date(now.getTime() - n * 86_400_000);

test("a new seller is limited to 3 open listings and 5 a day", () => {
  assert.equal(newSellerLimit({ active: 0, today: 0, oldestApproved: null }, now), null);
  assert.equal(newSellerLimit({ active: 2, today: 2, oldestApproved: null }, now), null);
  assert.match(newSellerLimit({ active: 3, today: 0, oldestApproved: null }, now), /3 listings open/);
  assert.match(newSellerLimit({ active: 2, today: 5, oldestApproved: null }, now), /Try again tomorrow/);
});

test("a listing approved a week ago lifts the limits; a newer one does not", () => {
  assert.equal(newSellerLimit({ active: 9, today: 9, oldestApproved: days(8) }, now), null);
  assert.equal(newSellerLimit({ active: 9, today: 0, oldestApproved: days(7) }, now), null);
  assert.ok(newSellerLimit({ active: 3, today: 0, oldestApproved: days(2) }, now));
});
