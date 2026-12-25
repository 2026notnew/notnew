import test from "node:test";
import assert from "node:assert/strict";
import { checkSpam, importerSpam, holdReason, repeatOfOwn, rateLimited, brandsIn, normalizeText } from "../src/lib/spam.ts";

const ids = (f) => checkSpam(f).map((h) => h.ruleId);
const clean = {
  title: "1967 Rolex Submariner 5513 with box and papers",
  description: "Original dial and hands, serviced in 2019. Comes with the original box, papers and a service receipt. Case has light wear.",
  url: "https://www.ebay.com/itm/123456",
};

test("an ordinary find is clean", () => {
  assert.deepEqual(ids(clean), []);
});

test("S1 repeated keywords", () => {
  assert.ok(ids({ ...clean, title: "Vintage watch vintage watch vintage rolex" }).includes("S1"));
  assert.ok(ids({ ...clean, description: Array(9).fill("collectible").join(" ") + " nice piece in good shape overall" }).includes("S1"));
  const low = Array(60).fill("rare vintage antique old").join(" ");
  assert.ok(ids({ ...clean, description: low }).includes("S1"));
  assert.deepEqual(ids({ ...clean, title: "Rolex 1675 GMT-Master Pepsi bezel, Rolex box" }), []); // twice is fine
});

test("S2 separator stuffing", () => {
  assert.ok(ids({ ...clean, title: "rolex | omega | seiko | watch | vintage | cheap | best" }).includes("S2"));
  assert.deepEqual(ids({ ...clean, title: "Lionel 2046, tender, 4-4-2, boxed, 1950" }), []);
});

test("S3 brand stuffing", () => {
  const r = checkSpam({ ...clean, title: "Rolex Omega Cartier Seiko Patek watches" });
  assert.equal(r[0].ruleId, "S3");
  assert.deepEqual(brandsIn("Rolex and Omega, Rolex again").sort(), ["omega", "rolex"]);
  assert.deepEqual(ids({ ...clean, title: "Omega Speedmaster, sold with Rolex-style bracelet" }), []);
});

test("S4 all caps", () => {
  assert.ok(ids({ ...clean, title: "AMAZING RARE VINTAGE WATCH BUY NOW" }).includes("S4"));
  assert.deepEqual(ids({ ...clean, title: "Rolex GMT-Master II 16710" }), []);
  assert.deepEqual(ids({ ...clean, title: "NASA Apollo EVA" }), []); // short
});

test("S5 symbols and emoji", () => {
  assert.ok(ids({ ...clean, title: "!!!!!! great watch !!!!!!" }).includes("S5"));
  assert.ok(ids({ ...clean, title: "🔥🔥🔥 Rolex 🔥🔥 for sale" }).includes("S5"));
  assert.ok(ids({ ...clean, title: "★☆★☆ ~~~ *** ### @@@" }).includes("S5"));
  assert.deepEqual(ids({ ...clean, title: "Marx Tin Litho Pressed-Steel Truck (c. 1950) \"Mack\" #4" }), []);
});

test("S6 contact bait", () => {
  assert.ok(ids({ ...clean, description: clean.description + " Email me at dealer@gmail.com" }).includes("S6"));
  assert.ok(ids({ ...clean, description: clean.description + " Call 555-123-4567 today" }).includes("S6"));
  assert.ok(ids({ ...clean, description: clean.description + " Message me on WhatsApp" }).includes("S6"));
  assert.deepEqual(ids({ ...clean, description: clean.description + " Reference 5513, serial 1234567, made 1967-1968." }), []);
});

test("S7 links and redirects", () => {
  const d = (n) => clean.description + " " + Array.from({ length: n }, (_, i) => `https://a${i}.example.com/x`).join(" ");
  assert.ok(ids({ ...clean, description: d(3) }).includes("S7"));
  assert.deepEqual(ids({ ...clean, description: d(2) }), []);
  assert.ok(ids({ ...clean, description: clean.description + " see bit.ly/abc" , url: "https://bit.ly/abc"}).includes("S7"));
  assert.ok(ids({ ...clean, url: "https://example.com/out?redirect=https://other.test/page" }).includes("S7"));
  assert.deepEqual(ids({ ...clean, url: "https://example.com/item?ref=home&u=5" }), []);
  assert.ok(ids({ ...clean, url: "https://www.ebay.com@evil.test/itm/1" }).includes("S7"));
});

test("S8 spam and counterfeit phrases", () => {
  assert.ok(ids({ ...clean, description: clean.description + " Super clone, AAA grade, ships fast." }).includes("S8"));
  assert.ok(ids({ ...clean, title: "Rolex Submariner - click here to buy" }).includes("S8"));
  assert.deepEqual(ids({ ...clean, description: clean.description + " Acting on a tip, bought in 1990." }), []);
});

test("a hit carries a readable reason", () => {
  const h = checkSpam({ ...clean, title: "Rolex Omega Cartier Seiko Patek watches" });
  assert.match(h[0].reason, /^S3: brand-name stuffing \(title names 5 brands/);
  assert.match(holdReason(h), /^S3:/);
  assert.equal(holdReason([]), null);
});

test("S9 repeat of the user's own find", () => {
  assert.equal(repeatOfOwn("Rolex 5513!", ["rolex  5513", "other"])?.ruleId, "S9");
  assert.equal(repeatOfOwn("Rolex 1016", ["rolex 5513"]), null);
  assert.equal(normalizeText("Héllo, World!"), "hello world");
});

test("rate limit per hour and per day", () => {
  assert.equal(rateLimited(4, 10), null);
  assert.match(rateLimited(5, 5), /last hour/);
  assert.match(rateLimited(1, 20), /today's limit/);
});

test("importer holds title stuffing for review, leaves real titles alone", () => {
  const v = importerSpam({ title: "Rolex Omega Cartier Seiko Patek | watches | cheap" });
  assert.equal(v.action, "review");
  assert.match(v.reason, /^S[23]:/);
  assert.equal(importerSpam({ title: "1967 Rolex Submariner 5513", note: "Original dial." }), null);
  assert.equal(importerSpam({ title: "LIONEL 2046 LOCOMOTIVE AND TENDER" }), null); // caps is not an importer rule
});
