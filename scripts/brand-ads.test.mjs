// Brand ads route to Advertising & Signs > <maker> and cross-list to the maker.
//   npm run test:brand-ads
import { test } from "node:test";
import assert from "node:assert/strict";
import { brandAdRoute } from "../src/lib/brand-ads.ts";

test("a Rolex magazine ad files under Rolex advertising, cross-listed to Rolex", () => {
  const v = brandAdRoute("WATCHES", { title: "1971 Rolex GMT-Master 1675 Pan Am pilot magazine ad" });
  assert.equal(v.category, "ADVERTISING_WATCHES_ROLEX");
  assert.deepEqual(v.alsoIn, ["WATCHES_ROLEX"]);
});

test("a dealer sign also shows on the Signs page", () => {
  const v = brandAdRoute("SIGNS", { title: "1970s Cartier illuminated official dealer sign" });
  assert.equal(v.category, "ADVERTISING_WATCHES");
  assert.deepEqual(v.alsoIn, ["WATCHES_CARTIER", "SIGNS"]);
});

test("a racing ad keeps Motorsport as a cross-list", () => {
  const v = brandAdRoute("AUTOMOTIVE_MOTORSPORT", { title: '1968 Rolex "If you were racing" Advertisement' });
  assert.equal(v.category, "ADVERTISING_WATCHES_ROLEX");
  assert.deepEqual(v.alsoIn, ["WATCHES_ROLEX", "AUTOMOTIVE_MOTORSPORT"]);
});

test("posters stay in Posters and gain both cross-lists", () => {
  const v = brandAdRoute("POSTERS_ADVERTISING", { title: "Rolex, Herbert Leupin poster" });
  assert.equal(v.category, "POSTERS_ADVERTISING");
  assert.deepEqual(v.alsoIn, ["ADVERTISING_WATCHES_ROLEX", "WATCHES_ROLEX"]);
});

test("watches themselves are left alone", () => {
  for (const title of [
    "Rolex Datejust 1601 with display caseback",
    "Seiko 6139 AD dial",
    "Omega Seamaster manual wind",
    "Rolex Submariner 5513 box and papers",
  ]) {
    assert.equal(brandAdRoute("WATCHES_ROLEX", { title }).rule, null, title);
  }
});

test("a camera with no ad word stays a camera", () => {
  assert.equal(brandAdRoute("CAMERAS_LEICA", { title: "Leica M3 with Summicron 50mm" }).rule, null);
});

test("a Leica shop display goes to Camera Advertising", () => {
  const v = brandAdRoute("CAMERAS_LEICA", { title: "Leitz CL shop display hand" });
  assert.equal(v.category, "ADVERTISING_CAMERAS");
  assert.deepEqual(v.alsoIn, ["CAMERAS_LEICA", "SIGNS"]);
});

test("unknown categories are dropped", () => {
  const valid = new Set(["WATCHES_ROLEX", "WATCHES"]);
  const v = brandAdRoute("WATCHES", { title: "Rolex Oyster advertisement" }, valid);
  assert.equal(v.category, "WATCHES");
  assert.deepEqual(v.alsoIn, ["WATCHES_ROLEX"]);
});

test("a watch sold with its papers and brochure is still a watch", () => {
  for (const title of [
    "Omega Speedmaster 145.022 with box, papers and booklet",
    "Rolex Explorer 14270 full set with original brochure",
    "Cartier Tank in showroom condition",
  ]) {
    assert.equal(brandAdRoute("WATCHES", { title }).rule, null, title);
  }
});
