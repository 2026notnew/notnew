// Folding model categories into chips: slugs, labels and keywords.
//   npm run test:fold
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelLabel, planFold, slugify } from "../src/lib/fold-children.ts";

const rolex = { key: "WATCHES_ROLEX", label: "Rolex" };

test("the maker's name is dropped from the front of the model", () => {
  assert.equal(modelLabel("Rolex", "Rolex GMT-Master"), "GMT-Master");
  assert.equal(modelLabel("Rolex", "Rolex Day-Date"), "Day-Date");
  assert.equal(modelLabel("Rolex", "Rolexa"), "Rolexa");
  assert.equal(modelLabel("Omega", "Omega Genève"), "Genève");
});

test("slugs match the existing chip slugs", () => {
  assert.equal(slugify("GMT-Master"), "gmt-master");
  assert.equal(slugify("Day-Date"), "day-date");
  assert.equal(slugify("Genève"), "geneve");
  assert.equal(slugify("Tall & Slim"), "tall-and-slim");
});

test("a child whose model exists joins that chip and keeps its keywords", () => {
  const steps = planFold(
    rolex,
    [{ key: "WATCHES_ROLEX_ROLEX_SUBMARINER", slug: "rolex-submariner", label: "Rolex Submariner", theme: "rolex submariner" }],
    [{ slug: "submariner", label: "Submariner", keywords: ["submariner"] }],
    new Map([["rolex submariner", ["rolex submariner", "submariner date"]]]),
  );
  assert.equal(steps.length, 1);
  assert.equal(steps[0].existing, true);
  assert.equal(steps[0].model.slug, "submariner");
  assert.deepEqual(steps[0].model.keywords, ["submariner", "rolex submariner", "submariner date"]);
});

test("a child with no chip makes one named from its label", () => {
  const [s] = planFold(rolex, [{ key: "K", slug: "rolex-oyster", label: "Rolex Oyster", theme: null }], [], new Map());
  assert.equal(s.existing, false);
  assert.deepEqual(s.model, { slug: "oyster", label: "Oyster", keywords: ["oyster"] });
});

test("--map joins a child to a differently named chip and adds its words", () => {
  const [s] = planFold(
    rolex,
    [{ key: "OYS", slug: "rolex-oyster", label: "Rolex Oyster", theme: null }],
    [{ slug: "oyster-perpetual", label: "Oyster Perpetual", keywords: ["oyster perpetual"] }],
    new Map(),
    new Map([["OYS", "oyster-perpetual"]]),
  );
  assert.equal(s.model.slug, "oyster-perpetual");
  assert.equal(s.existing, true);
  assert.deepEqual(s.model.keywords, ["oyster perpetual", "oyster"]);
  assert.throws(() => planFold(rolex, [{ key: "X", slug: "x", label: "Rolex X", theme: null }], [], new Map(), new Map([["X", "nope"]])), /doesn't exist/);
});

test("child-only words become chip keywords, so \"Standard Gauge Prewar\" still finds its era", () => {
  const steps = planFold(
    { key: "TRAINS_LIONEL", label: "Lionel" },
    [{ key: "LSTD", slug: "lionel-prewar-standard", label: "Prewar Standard Gauge", theme: "lionel prewar standard" }],
    [],
    new Map([["lionel prewar standard", ["lionel standard gauge"]]]),
    new Map(),
    new Map([["lionel prewar standard", ["Standard Gauge", "wide gauge"]]]),
  );
  assert.deepEqual(steps[0].model.keywords, ["lionel standard gauge", "standard gauge", "wide gauge", "prewar standard gauge"]);
});

test("Lionel era chips file the titles the dry run left without a chip", async () => {
  const { modelOf } = await import("../src/lib/models.ts");
  const kids = [
    ["LSTD", "Prewar Standard Gauge", "lionel prewar standard", ["lionel standard gauge"], ["standard gauge", "std gauge", "wide gauge"]],
    ["LPRE", "Prewar O Gauge", "lionel prewar o", ["lionel prewar", "prewar lionel"], ["prewar", "pre-war", "pre war"]],
    ["LPOST", "Postwar O Gauge", "lionel postwar o", ["lionel postwar", "postwar lionel"], ["postwar", "post-war", "o27", "o-27"]],
  ];
  const steps = planFold(
    { key: "TRAINS_LIONEL", label: "Lionel" },
    kids.map(([key, label, theme]) => ({ key, slug: key.toLowerCase(), label, theme })),
    [],
    new Map(kids.map(([, , theme, global]) => [theme, global])),
    new Map(),
    new Map(kids.map(([, , theme, , child]) => [theme, child])),
  );
  const rules = steps.map((s) => ({ categoryKey: "TRAINS_LIONEL", ...s.model }));
  const chip = (t) => modelOf("TRAINS_LIONEL", t, rules);
  assert.equal(chip("Lionel 408E Locomotive Standard Gauge Prewar"), "prewar-standard-gauge");
  assert.equal(chip("Lionel 1654 O Gauge Prewar Steam Engine"), "prewar-o-gauge");
  assert.equal(chip("Lionel 2333 Santa Fe F3 O Gauge Postwar"), "postwar-o-gauge");
});
