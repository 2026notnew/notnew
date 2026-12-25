import test from "node:test";
import assert from "node:assert/strict";
import { holdLabel, holdWords } from "../src/lib/hold-words.ts";

test("P3 reads as words, other holds keep their rule's own reason", () => {
  assert.equal(holdLabel("P3: photo didn't load at import"), "Held: photo didn't load");
  assert.match(holdWords("P3: photo didn't load at import").words, /Photo didn't load when it was imported/);
  assert.equal(holdWords("R9: Raider Moto (sold stock?)").words, "Raider Moto (sold stock?)");
  assert.equal(holdLabel("R9: Raider Moto (sold stock?)"), "Held R9");
});
