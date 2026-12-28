// Seller title noise. npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTitle } from "../src/lib/title-clean.ts";

test("strips AS OF stamps", () => {
  assert.equal(cleanTitle("LUFKIN TRAMMEL POINTS EXCELSIOR 118742 - AS OF DEC 21"), "LUFKIN TRAMMEL POINTS EXCELSIOR");
  assert.equal(cleanTitle("Stanley No. 4 plane - as of July 7"), "Stanley No. 4 plane");
});
test("strips stock numbers only on shouted titles", () => {
  assert.equal(cleanTitle("LUFKIN RULE EXCELSIOR 104477"), "LUFKIN RULE EXCELSIOR");
  assert.equal(cleanTitle("Rolex Datejust 16234 12345"), "Rolex Datejust 16234 12345");
});
test("leaves normal titles and never empties one", () => {
  assert.equal(cleanTitle("Converse x Off-White Chuck 70"), "Converse x Off-White Chuck 70");
  assert.equal(cleanTitle("AS OF DEC 21"), "AS OF DEC 21");
});
