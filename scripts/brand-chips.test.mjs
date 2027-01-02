import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modelsOf } from "../src/lib/models.ts";

const spec = Object.entries(JSON.parse(readFileSync(new URL("../config/brand-chips.json", import.meta.url), "utf8"))).filter(([k]) => k !== "_why");
const rules = spec.flatMap(([categoryKey, ms]) => ms.map((m) => ({ categoryKey, ...m })));

test("real titles get their chips", () => {
  assert.deepEqual(modelsOf("TOOLS_PLANES", "Record Plough Plane No. 043", rules).sort(), ["plow", "record"]);
  assert.deepEqual(modelsOf("POSTERS_ADVERTISING_AUTOMOTIVE", "ADAC 500 km Nürburgring 1955 Maserati 150S poster", rules), ["nurburgring"]);
  assert.deepEqual(modelsOf("AUTOMOTIVE_MOTORSPORT_SIGNED_ITEMS", "1994 Ayrton Senna Sabelts signed and dated", rules), ["ayrton-senna"]);
  assert.deepEqual(modelsOf("GAMES_TOYS_ACTION_FIGURES", "Kenner Power Droid on ROTJ 65-back card", rules), ["star-wars"]);
});
test("only the three filter rows, no chip twice in a category", () => {
  for (const r of rules) assert.ok(["Model", "Subject", "Maker"].includes(r.group), r.slug);
  for (const [k, ms] of spec) assert.equal(new Set(ms.map((m) => m.slug)).size, ms.length, k);
});
