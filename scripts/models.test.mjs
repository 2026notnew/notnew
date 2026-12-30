// A find carries every model chip it matches (Music posters: promoter series, artists).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modelsOf, modelOf, modelFields } from "../src/lib/models.ts";

const cfg = JSON.parse(readFileSync(new URL("../config/music-poster-models.json", import.meta.url), "utf8"));
const rules = cfg.POSTERS_ROCK.map((m) => ({ categoryKey: "POSTERS_ROCK", ...m }));
const of = (t) => modelsOf("POSTERS_ROCK", t, rules).sort();

test("a find carries every model it matches; the longest keyword is the primary", () => {
  const t = "BG-23 - Grateful Dead - Wes Wilson - 1966 Poster - Fillmore Auditorium";
  assert.deepEqual(of(t), ["bill-graham", "fillmore", "grateful-dead", "wes-wilson"]);
  assert.equal(modelOf("POSTERS_ROCK", t, rules), "grateful-dead");
  assert.deepEqual(modelFields([]), { model: null, models: [] });
  assert.deepEqual(modelFields(["a", "b"]), { model: "a", models: ["a", "b"] });
});

test("catalog-number prefixes match, lookalikes do not", () => {
  assert.deepEqual(of("Spirit by Norman Orr (BG-265-1)"), ["bill-graham", "norman-orr"]);
  assert.deepEqual(of("NF-34 - The Ramones - 1988 Poster - The Fillmore"), ["bill-graham", "fillmore"]);
  assert.deepEqual(of("Youngbloods, Avalon Ballroom (FD-106-1)"), ["avalon", "family-dog", "youngbloods"]);
  assert.deepEqual(of("c.1940 Avalon Cigarettes Tobacco Advertising Paper Sign Poster"), []);
  assert.deepEqual(of("AOR 4.95 - Grateful Dead - 1970 Handbill - Santa Rosa"), ["art-of-rock", "grateful-dead"]);
});

test("Music chips sit in at most three filter rows, with the fixed names", () => {
  const groups = [...new Set(cfg.POSTERS_ROCK.map((m) => m.group))];
  assert.ok(groups.length <= 3);
  for (const g of groups) assert.ok(["Model", "Type", "Era", "Style", "Maker", "Subject", "Material", "Country", "Size / Gauge"].includes(g), g);
});

test("band and poster-artist chips ride along with the promoter series", () => {
  const t = "FD-35 - Quicksilver Messenger - Stanley Mouse Signed - 1966 Poster - Avalon Ballroom";
  assert.deepEqual(of(t), ["avalon", "family-dog", "quicksilver", "stanley-mouse"]);
  assert.deepEqual(of("Rick Griffin - The Who 1969 - Hollywood Palladium"), ["rick-griffin"]);
});
