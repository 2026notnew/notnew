// Find addresses and the SEO helpers: slugs, ids, sitemap and structured-data output.
//   npm run test:find-path
import { test } from "node:test";
import assert from "node:assert/strict";
import { findPath, findSlug, idFromSlug, slugify, topCategorySlug } from "../src/lib/find-path.ts";
import { breadcrumbLd, jsonLd, metaDescription, productLd } from "../src/lib/seo.ts";
import { sitemapIndexXml, urlsetXml } from "../src/lib/sitemap.ts";

const ID = "cmy6y3z6600ng4iud65l9yztl";

test("a title becomes plain lowercase words", () => {
  assert.equal(slugify("Rolex Submariner 5513 — Café Édition"), "rolex-submariner-5513-cafe-edition");
  assert.equal(slugify("Levi's & Co. ‘Big E’ 501"), "levis-and-co-big-e-501");
  assert.equal(slugify("  ***  "), "");
});

test("titles with no Latin letters or digits leave the id alone", () => {
  assert.equal(findSlug("腕時計", ID), ID);
  assert.equal(idFromSlug(findSlug("腕時計", ID)), ID);
});

test("long titles are cut at a word, never mid-word", () => {
  const s = slugify("Vintage Original 1960s Mid Century Danish Teak Sideboard With Sliding Doors And Tambour Fronts Excellent");
  assert.ok(s.length <= 60);
  assert.ok(!s.endsWith("-"));
  assert.equal(s, "vintage-original-1960s-mid-century-danish-teak-sideboard");
});

test("the id comes back off the end of the slug, whatever the words say", () => {
  assert.equal(idFromSlug(findSlug("Rolex Submariner 5513", ID)), ID);
  assert.equal(idFromSlug(ID), ID);
  // Title words that look like an id do not fool it: only the last 25 characters count.
  assert.equal(idFromSlug(findSlug("cabcdefghijklmnopqrstuvwx", ID)), ID);
  assert.equal(idFromSlug("rolex-submariner"), null);
  assert.equal(idFromSlug("rolex-" + ID + "-extra"), null);
});

test("the category in the address is the top of the tree", () => {
  const tree = [
    { key: "WATCHES", slug: "watches-clocks", parentKey: null },
    { key: "ROLEX", slug: "rolex", parentKey: "WATCHES" },
    { key: "SUB", slug: "submariner", parentKey: "ROLEX" },
  ];
  assert.equal(topCategorySlug(tree, "SUB"), "watches-clocks");
  assert.equal(topCategorySlug(tree, "WATCHES"), "watches-clocks");
  assert.equal(findPath("watches-clocks", { id: ID, title: "Rolex 5513" }), `/finds/watches-clocks/rolex-5513-${ID}`);
});

test("a cyclic or missing tree cannot hang the lookup", () => {
  const loop = [
    { key: "A", slug: "a", parentKey: "B" },
    { key: "B", slug: "b", parentKey: "A" },
  ];
  assert.equal(typeof topCategorySlug(loop, "A"), "string");
  assert.equal(topCategorySlug([], "NOPE"), "finds");
});

test("meta descriptions are one line, cut at a word", () => {
  assert.equal(metaDescription("A  short\n\nthing."), "A short thing.");
  const d = metaDescription("word ".repeat(80));
  assert.ok(d.length <= 156);
  assert.ok(d.endsWith("…"));
});

test("structured data never carries a closing script tag", () => {
  assert.ok(!jsonLd({ name: "</script><script>alert(1)</script>" }).includes("<"));
});

const base = { url: "https://x/finds/a/b", title: "T", description: "D", images: ["https://img/1.jpg"], condition: "USED_GOOD", available: true, sellerName: "eBay" };

test("a product offer needs a real price", () => {
  assert.equal(productLd({ ...base, priceAmount: null, priceCurrency: null }).offers, undefined);
  assert.equal(productLd({ ...base, priceAmount: 0, priceCurrency: null }).offers, undefined);
  // The shop feeds' price-on-application placeholders run to seven figures.
  assert.equal(productLd({ ...base, priceAmount: 1_082_801_000, priceCurrency: "USD" }).offers, undefined);
  const o = productLd({ ...base, priceAmount: 129.5, priceCurrency: null }).offers;
  assert.equal(o.price, 129.5);
  assert.equal(o.priceCurrency, "USD");
  assert.equal(o.availability, "https://schema.org/InStock");
  assert.equal(o.itemCondition, "https://schema.org/UsedCondition");
});

test("a sold find says so, and an unknown condition is left out", () => {
  const o = productLd({ ...base, condition: "UNKNOWN", available: false, priceAmount: 10, priceCurrency: "GBP" }).offers;
  assert.equal(o.availability, "https://schema.org/SoldOut");
  assert.equal(o.itemCondition, undefined);
  assert.equal(o.priceCurrency, "GBP");
});

test("breadcrumbs are numbered from 1", () => {
  const b = breadcrumbLd([{ name: "Home", url: "https://x/" }, { name: "Watches", url: "https://x/c" }]);
  assert.deepEqual(b.itemListElement.map((i) => i.position), [1, 2]);
});

test("sitemap files escape addresses and list one entry each", () => {
  const x = urlsetXml([{ loc: "https://x/a?b=1&c=2", lastmod: new Date("2026-12-30T00:00:00Z") }]);
  assert.ok(x.includes("a?b=1&amp;c=2"));
  assert.ok(x.includes("<lastmod>2026-12-30T00:00:00.000Z</lastmod>"));
  const idx = sitemapIndexXml("https://x", 3);
  assert.equal(idx.match(/<sitemap>/g).length, 3);
  assert.ok(idx.includes("https://x/sitemaps/2"));
});
