// The lean finder's rules and page readers. Pure: no network, no database, no model.
//   npm run test:lean-finds
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listingCards, listingLinks, plainTitle, readProductPage, sitemapUrls, wooCandidate } from "../src/lib/lean/page.ts";
import { badNote, chooseFeatured, enforceUsShare, exactCategory, leftOut, longestAgoFirst, pickFinds, rotate, saysCopy, stillNeeded, withoutShopName } from "../src/lib/lean/rules.ts";
import { addUsage, noSpend } from "../src/lib/lean/caption.ts";

const shop = (over = {}) => ({ name: "Shop", host: "shop.test", type: "woo", country: "US", category: "Collectibles", ...over });
const item = (over = {}) => ({ url: "https://shop.test/p/1", title: "1950s desk lamp", amount: 200, currency: "USD", imageUrl: "https://shop.test/1.jpg", sellerText: null, shopCategory: null, ...over });
const stock = (host, country, n) => {
  const s = shop({ host, country });
  return { shop: s, items: Array.from({ length: n }, (_, i) => ({ ...item({ url: `https://${host}/${i}`, title: `${host} ${i}` }), shop: s, usd: 200 })) };
};

test("config: every shop is complete and its patterns compile", () => {
  const { settings, shops } = JSON.parse(readFileSync(new URL("../config/lean-finder.json", import.meta.url), "utf8"));
  assert.ok(settings.minUsShare >= 0.5 && settings.maxPerShop <= 15 && settings.maxFeaturedPerDay <= 10);
  assert.equal(new Set(shops.map((s) => s.host.replace(/^www\./, ""))).size, shops.length, "a host is listed twice");
  for (const s of shops) {
    assert.ok(s.name && s.host && s.category && /^[A-Z]{2}$/.test(s.country), s.name);
    assert.ok(["woo", "shopify", "html", "sitemap", "rss"].includes(s.type), s.name);
    if (["html", "sitemap"].includes(s.type)) assert.ok(s.listing?.length && (s.link || s.card), s.name);
    for (const k of ["link", "card", "skipLink", "skipTitle", "onlyTitle", "price", "title", "titleCut", "photo"]) if (s[k]) new RegExp(s[k], "i");
  }
});

test("left out: cheap, sold, copies, guns, recent, unpriced", () => {
  const why = (over, s = shop(), usd = 200) => leftOut(item(over), s, usd, 100);
  assert.equal(why({}), null);
  assert.equal(why({}, shop(), 99), "too cheap");
  assert.equal(why({}, shop({ minPriceUsd: 50 }), 99), null);
  assert.equal(why({}, shop(), null), "no price");
  assert.equal(why({ title: "SOLD - Omega Seamaster" }), "sold");
  assert.equal(why({ title: "Omega Seamaster (Reserved)" }), "sold");
  assert.equal(why({ title: "Vintage 'Sold' sign, porcelain" }), null);
  assert.equal(why({ title: "Reproduction Shell sign" }), "common item");
  assert.equal(why({ title: "Flare gun set MK5" }), "gun");
  assert.equal(why({ title: "Victorian ivory page turner" }), "ivory");
  assert.equal(why({ title: "1960s Omega with ivory dial" }), null);
  assert.equal(why({ title: "2015 concert poster" }), "recent, not collectible");
  assert.equal(why({ title: "2015 concert poster, signed and numbered" }), null);
  assert.equal(why({ title: "2015 concert poster" }, shop({ newerOk: true })), null);
  assert.equal(why({ title: "Porsche 911, 1972, restored 2015" }), null);
  assert.equal(why({ imageUrl: null }), "no photo");
  assert.equal(why({ amount: 999999 }), "placeholder price");
});

test("a copy admitted in the seller's text is caught; a denial isn't", () => {
  assert.ok(saysCopy(item({ sellerText: "Heavy double sided reproduction soda flange sign." })));
  assert.ok(!saysCopy(item({ sellerText: "This is not a reproduction." })));
  assert.ok(!saysCopy(item({ title: "Signed replica helmet", sellerText: "Half scale replica helmet." })));
});

test("15 per shop at most, and US sellers hold half", () => {
  const got = pickFinds([stock("a.test", "US", 40), stock("b.test", "GB", 40), stock("c.test", "DE", 40)], { target: 150, maxPerShop: 15, minUsShare: 0.5 });
  const n = (h) => got.filter((g) => g.shop.host === h).length;
  assert.equal(n("a.test"), 15);
  assert.equal(n("b.test") + n("c.test"), 15);
  assert.ok(got.filter((g) => g.shop.country === "US").length * 2 >= got.length);
  assert.equal(enforceUsShare(stock("b.test", "GB", 5).items, 0.5).length, 0);
});

test("the order of shops changes daily and every shop is in it", () => {
  const list = Array.from({ length: 130 }, (_, i) => i);
  assert.deepEqual([...rotate(list, 20820)].sort((a, b) => a - b), list);
  assert.notDeepEqual(rotate(list, 20820), rotate(list, 20821));
});

test("shops take turns: longest unread first, and reading stops once there is enough", () => {
  const list = ["a", "b", "c"].map((host) => ({ host }));
  assert.deepEqual(longestAgoFirst(list, { a: "2027-01-02", b: "2027-01-01" }).map((s) => s.host), ["c", "b", "a"]);
  const o = { target: 100, minUsShare: 0.5 };
  assert.ok(stillNeeded({ us: 40, abroad: 50 }, "GB", o));
  assert.ok(!stillNeeded({ us: 10, abroad: 60 }, "GB", o));
  assert.ok(stillNeeded({ us: 10, abroad: 500 }, "US", o));
  assert.ok(!stillNeeded({ us: 60, abroad: 500 }, "US", o));
});

test("categories must exist on the site, in the site's spelling", () => {
  const tree = ["Clothing & Jewelry > Men’s", "Toys & Games > Trains > Märklin"];
  assert.equal(exactCategory("clothing & jewelry > men's", tree), "Clothing & Jewelry > Men’s");
  assert.equal(exactCategory("Toys & Games > Trains > Marklin", tree), "Toys & Games > Trains > Märklin");
  assert.equal(exactCategory("Toys & Games > Trains > Hornby", tree), null);
});

test("notes: short, no invented numbers, nothing about the listing", () => {
  const c = item({ title: "1961 Rolex Submariner 5512", sellerText: "Case 40mm, rare dial." });
  assert.equal(badNote("Rare chapter ring dial, 40mm case", c), null);
  assert.match(badNote("One of 300 made", c), /300/);
  assert.ok(badNote("Seller gives no further detail", c));
  assert.ok(badNote("We love this rare dial", c));
  assert.ok(badNote("word ".repeat(19), c));
});

test("featured: the seller's own sentence, one per shop, capped", () => {
  const s = shop();
  const strong = { ...item({ sellerText: "Measures ten inches. This is one of only three known surviving examples of the prototype. Email us for shipping." }), shop: s, usd: 200 };
  const got = chooseFeatured([strong, { ...strong }, { ...item({ sellerText: "A nice old lamp in good shape with a shade that works." }), shop: s, usd: 200 }], 10);
  assert.deepEqual([...got.values()], ["This is one of only three known surviving examples of the prototype."]);
  assert.equal(chooseFeatured([strong], 0).size, 0);
});

test("WooCommerce products: minor units, entities, sold", () => {
  const p = { name: "Stanley &#8220;No. 1&#8221; &amp; box", permalink: "https://s.test/product/1/", is_in_stock: true, prices: { price: "125000", currency_code: "GBP", currency_minor_unit: 2 }, images: [{ src: "https://s.test/1.jpg" }], categories: [{ name: "Planes" }] };
  const c = wooCandidate(p);
  assert.deepEqual([c.title, c.amount, c.currency, c.shopCategory], ["Stanley “No. 1” & box", 1250, "GBP", "Planes"]);
  assert.equal(wooCandidate({ ...p, is_in_stock: false }), null);
});

test("product pages: JSON-LD, a bookseller's Book, and shop patterns", () => {
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  const offers = { "@type": "Offer", price: "1,200.00", priceCurrency: "EUR", availability: "https://schema.org/InStock" };
  const a = readProductPage(ld({ "@graph": [{ "@type": "Product", name: "Lamp", image: "/a.jpg", offers }] }), "https://s.test/x", { currency: "USD" });
  assert.deepEqual([a.item.title, a.item.amount, a.item.currency, a.item.imageUrl, a.gone], ["Lamp", 1200, "EUR", "https://s.test/a.jpg", false]);
  const b = readProductPage(ld({ "@type": "Book", name: "Scoop", offers: { price: 90 } }), "https://s.test/x", { currency: "GBP" });
  assert.deepEqual([b.item.title, b.item.amount, b.item.currency], ["Scoop", 90, "GBP"]);
  assert.ok(readProductPage(ld({ "@type": "Product", name: "Gone lamp", offers: { ...offers, availability: "SoldOut" } }), "https://s.test/x", { currency: "USD" }).gone);
  const c = readProductPage('<h1>Plain page chair</h1><b class="p">$450</b>', "https://s.test/x", { currency: "USD", price: /class="p">(\$[\d,]+)/ });
  assert.equal(c.item.amount, 450);
});

test("listing pages and sitemaps", () => {
  const html = '<a href="/p/one#x">1</a><a href="HTTP://www.s.test/p/two">2</a><a href="https://other.test/p/3">3</a><a href="/about">4</a>';
  assert.deepEqual(listingLinks(html, "https://www.s.test/", /\/p\//), ["https://www.s.test/p/one", "https://www.s.test/p/two"]);
  const cards = listingCards('<li><a href="/p/1">x</a> <i>$90</i></li><li><a href="/p/2">y</a> SOLD</li>', "https://s.test", /<li><a href="(?<url>[^"]+)">\w<\/a> <i>(?<price>\$\d+)/gi);
  assert.deepEqual(cards, [{ url: "https://s.test/p/1", price: "$90" }]);
  const xml = "<urlset><url><loc>https://s.test/a</loc><lastmod>2026-01-01</lastmod></url><url><loc>https://s.test/b</loc><lastmod>2026-12-01</lastmod></url></urlset>";
  assert.deepEqual(sitemapUrls(xml).map((u) => u.url), ["https://s.test/b", "https://s.test/a"]);
});

test("titles lose markup and the shop's own name", () => {
  assert.equal(plainTitle("Gear Robot <font color=red>NEW</font> &amp;#8217;58"), "Gear Robot NEW ’58");
  assert.equal(withoutShopName("Plow plane — Buy Antique Tools", "Buy Antique Tools"), "Plow plane");
});

test("model cost is counted from the tokens used", () => {
  const s = noSpend();
  addUsage(s, { input_tokens: 1e6, output_tokens: 1e6, cache_creation_input_tokens: 0, cache_read_input_tokens: 1e6 });
  assert.equal(s.usd.toFixed(3), "0.610");
});
