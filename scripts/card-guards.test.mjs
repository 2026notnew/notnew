import test from "node:test";
import assert from "node:assert/strict";
import { matchesAny } from "../src/lib/keywords.ts";
import { words } from "../src/lib/posters.ts";
import taxonomy from "../config/taxonomy.json" with { type: "json" };

const SPORT = ["rookie card", "hobby box", "wax box", "wax pack"];
const GAME = ["booster pack", "booster box", "holo card", "old-back"];
const t = (s) => words(s);

test("sports-card keywords need a sport word", () => {
  assert.equal(matchesAny(t("1957 Topps Bart Starr rookie card PSA 7"), SPORT), true);
  assert.equal(matchesAny(t("Amazing Spider-Man #3 CGC 6.0 first appearance rookie card of Doctor Octopus"), SPORT), false);
  assert.equal(matchesAny(t("Pokemon rookie card style holo box"), SPORT), false);
});

test("card-game keywords need a game word", () => {
  assert.equal(matchesAny(t("Zapdos Gym old-back Japanese holo card pokemon"), GAME), true);
  assert.equal(matchesAny(t("1973 Topps basketball holo card"), GAME), false);
  assert.equal(matchesAny(t("Batman #171 CGC 5.5 booster pack ad"), GAME), false);
});

test("taxonomy files sports cards under Sports and card games under Trading Card Games", () => {
  const e = taxonomy.entries;
  assert.ok(e.some((x) => x.label === "Sports Cards" && x.parent === "Sports"));
  assert.ok(e.some((x) => x.label === "Pokémon Cards" && x.parent === "Trading Card Games"));
  assert.ok(!e.some((x) => x.parent === "Sports Cards" && /pok[eé]mon|magic|yu-?gi/i.test(x.label)));
});
