import test from "node:test";
import assert from "node:assert/strict";
import { categoryPassRoute } from "../src/lib/category-pass.ts";
import { CATS, RULES, RENAMES } from "../src/lib/category-pass-rules.ts";

const all = new Set([...CATS.map((c) => c.key), ...RULES.flatMap((r) => [r.to, ...r.from])]);

test("a Vespa in Motorcycles goes to the Vespa category", () => {
  const v = categoryPassRoute("MOTORCYCLES", "1965 Vespa GS 160 scooter", all);
  assert.equal(v.category, "MOTORCYCLES_VESPA");
  assert.ok(v.rule);
});

test("a Porsche in Cars goes to Porsche, a plain car stays", () => {
  assert.equal(categoryPassRoute("CARS", "Porsche 911 owner's pack", all).category, "CARS_PORSCHE");
  assert.deepEqual(categoryPassRoute("CARS", "Dealer showroom lamp", all), { category: "CARS", rule: null });
});

test("a wrench in Garage Tools goes to Wrenches, and Sockets/Ratchets/Pliers are not categories", () => {
  const v = categoryPassRoute("GARAGE_TOOLS", "Snap-on adjustable wrench 12 inch", all);
  assert.match(v.category, /WRENCHES$/);
  const labels = CATS.map((c) => c.label);
  for (const held of ["Sockets", "Ratchets", "Pliers"]) assert.ok(!labels.includes(held), held);
});

test("a rule never moves a find out of a category it does not read", () => {
  assert.equal(categoryPassRoute("POSTERS", "Vespa advertising poster", all).rule?.startsWith("misfile") ?? false, false);
});

test("a missing target category leaves the find alone", () => {
  const v = categoryPassRoute("MOTORCYCLES", "Vespa GS", new Set(["MOTORCYCLES"]));
  assert.deepEqual(v, { category: "MOTORCYCLES", rule: null });
});

test("nothing is deleted or rolled up: only the three approved renames, nothing under Curiosities", () => {
  assert.equal(RENAMES.length, 3);
  assert.ok(!CATS.some((c) => c.parentKey === "CURIOSITIES"));
});

test("loose title words no longer pull the wrong finds into the new subcategories", () => {
  const to = (cat, title) => categoryPassRoute(cat, title, all).category;
  assert.equal(to("MILITARIA", "Edo Period Samurai Armour with Kabuto"), "MILITARIA");
  assert.equal(to("MILITARIA", "British WWI Officer's Sword"), "MILITARIA");
  assert.equal(to("MILITARIA", "Japanese Sword Katana, Registered"), "MILITARIA_JAPANESE_SWORDS");
  assert.equal(to("TOYS_TIN_WINDUP", "Vintage Japan Battery Operated Space Robot"), "TOYS_TIN_WINDUP_BATTERY_OPERATED");
  assert.equal(to("GAMES_TOYS", "Alps Japan Battery Operated Drinking Bear"), "TOYS_TIN_WINDUP_BATTERY_OPERATED");
  assert.equal(to("TOYS_TIN_WINDUP", "Robot Super Recorder 24 camera"), "TOYS_TIN_WINDUP");
  assert.equal(to("TOOLS_CHESTS", "Gerstner 7-Drawer Machinist Chest"), "TOOLS_CHESTS_MACHINIST_CHESTS");
  assert.equal(to("TOOLS_CHESTS", "Snap-on 3-Drawer Roll Cabinet"), "TOOLS_CHESTS_MECHANICS_CHESTS_CABINETS");
  assert.equal(to("BOOKS_PAPER_EPHEMERA", "Buzz Aldrin signed copy of his memoir"), "BOOKS_PAPER_EPHEMERA");
  assert.equal(to("BOOKS_PAPER", "Buzz Aldrin signed copy of his memoir"), "RARE_BOOKS_SIGNED_INSCRIBED");
  assert.equal(to("BOOKS_PAPER_EPHEMERA", "Saint Anthony devotional card"), "BOOKS_PAPER_EPHEMERA");
  assert.equal(to("BOOKS_PAPER_EPHEMERA", "The Letters of Horace Walpole"), "BOOKS_PAPER_EPHEMERA");
  assert.equal(to("TOOLS_WOODWORKING", "Hammer Whey - 24 Servings"), "TOOLS_WOODWORKING");
  assert.equal(to("MOTORCYCLES", "Yamaha XS650 with Norton decals"), "MOTORCYCLES");
});

test("license plates leave Curiosities, the Automobilia parent and stray categories for License Plates & Toppers", () => {
  const ok = new Set([...all, "AUTOMOBILIA_PLATES"]);
  for (const [from, t] of [
    ["CURIOSITIES", "1938 Alabama License Plates (pair)"],
    ["CURIOSITIES", "1915 California Porcelain License Plate, Low Four-Digit 7952"],
    ["AUTOMOTIVE_AUTOMOBILIA", "1939 New Mexico License Plate"],
    ["CERAMICS_PLATES_TABLEWARE", "1911 Michigan Porcelain License Plate Auto Tag 21624"],
    ["MOTORCYCLES", "1951 California Motorcycle License Plate"],
    ["PETROLIANA", "Skelly Gasoline License Plate Topper (Johnson Oil Co.)"],
  ]) assert.equal(categoryPassRoute(from, t, ok).category, "AUTOMOBILIA_PLATES", t);
  for (const [from, t] of [
    ["CURIOSITIES", "Hope Japan Space Patrol Tank, Tin Plate"],
    ["CERAMICS_PLATES_TABLEWARE", "Seven American Airlines salad plates by Syracuse, 1980s"],
    ["CURIOSITIES", "Vintage Industrial Laboratory Hot Plate"],
  ]) assert.notEqual(categoryPassRoute(from, t, ok).category, "AUTOMOBILIA_PLATES", t);
});
