import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionFor, conditionScope, guessCondition, parseCondition } from "@/lib/condition";

test("NOS from the abbreviation in capitals or the phrase", () => {
  assert.equal(guessCondition("NOS Holley 4150 carburetor"), "NOS");
  assert.equal(guessCondition("N.O.S. Lucas headlamp"), "NOS");
  assert.equal(guessCondition("Vintage Bulova, new old stock"), "NOS");
  assert.equal(guessCondition("Fender amp NIB"), "NOS");
  assert.equal(guessCondition("Dead stock 1970s Levi's 501"), "NOS");
});

test("lowercase 'nos' and numbered 'Nos.' are not NOS", () => {
  assert.equal(guessCondition("Prints Nos. 3 and 4 from the series"), "UNKNOWN");
  assert.equal(guessCondition("Nosferatu poster 1922"), "UNKNOWN");
  assert.equal(guessCondition("Two KNOBS for a radio"), "UNKNOWN");
});

test("for parts wins over a good grade", () => {
  assert.equal(guessCondition("Leica M3", "Excellent condition cosmetically but sold for parts or repair"), "FOR_PARTS");
  assert.equal(guessCondition("Tube radio, not working"), "FOR_PARTS");
  assert.equal(guessCondition("Pinball machine", "It doesn't work right now"), "FOR_PARTS");
  assert.equal(guessCondition("Amp", "not in working order"), "FOR_PARTS");
});

test("used grades", () => {
  assert.equal(guessCondition("Omega Seamaster", "in excellent condition"), "USED_EXCELLENT");
  assert.equal(guessCondition("Near mint Gibson case"), "USED_EXCELLENT");
  assert.equal(guessCondition("Eames chair, very good condition"), "USED_GOOD");
  assert.equal(guessCondition("Tool chest in fair condition"), "USED_FAIR");
  assert.equal(guessCondition("Lathe", "needs some TLC"), "USED_FAIR");
  assert.equal(guessCondition("Open box Technics SL-1200"), "NEW_OPEN_BOX");
});

test("nothing said is unknown", () => {
  assert.equal(guessCondition("1965 Gibson ES-335"), "UNKNOWN");
  assert.equal(guessCondition(null, undefined, ""), "UNKNOWN");
  assert.equal(guessCondition("Sold as is"), "UNKNOWN");
});

test("source fields come first", () => {
  assert.equal(conditionFor({ source: "EBAY", conditionId: "7000", title: "Excellent condition radio" }), "FOR_PARTS");
  assert.equal(conditionFor({ source: "EBAY", conditionId: "3000", title: "Radio in good condition" }), "USED_GOOD");
  assert.equal(conditionFor({ source: "EBAY", conditionId: "3000", title: "Radio" }), "UNKNOWN");
  assert.equal(conditionFor({ source: "REVERB", conditionId: "very-good", title: "Strat" }), "USED_GOOD");
  assert.equal(conditionFor({ source: "REVERB", conditionId: "non-functioning", title: "Strat" }), "FOR_PARTS");
  assert.equal(conditionFor({ source: "CRAIGSLIST", conditionId: "7000", title: "NOS fender" }), "NOS");
});

test("search scope: none or all picked means no filter", () => {
  assert.equal(conditionScope(undefined), null);
  assert.equal(conditionScope(["nos", "open-box", "excellent", "good", "fair", "parts", "unknown"]), null);
  assert.deepEqual(conditionScope(["nos", "unknown", "bogus"]), ["NOS", "UNKNOWN"]);
  assert.deepEqual(conditionScope("parts"), ["FOR_PARTS"]);
});

test("form values", () => {
  assert.equal(parseCondition("USED_GOOD"), "USED_GOOD");
  assert.equal(parseCondition("mint"), "UNKNOWN");
  assert.equal(parseCondition(null), "UNKNOWN");
});
