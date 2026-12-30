// Checks the listing classifiers on saved pages. No network, no database.
//   npm run test:listings      (Node 22.18+ runs the .ts module directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyCraigslistPage,
  classifyEbayItem,
  classifyEtsyListing,
  classifyShopifyProduct,
  isAuctionLot,
  judgeAuctionLot,
  liveLotHandles,
  classifyShopPage,
  redirectedAway,
  craigslistImageKey,
  ebayItemPath,
  etsyListingId,
  goneText,
  isBlocked,
  parseCraigslistUrl,
  parseSearchResults,
  pickRelisting,
  relistQuery,
} from "../src/lib/ingest/listing-status.ts";

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/listing-status/${name}`, import.meta.url), "utf8");

const DREXEL_URL =
  "https://sfbay.craigslist.org/sfc/fuo/d/san-francisco-vintage-mcm-drexel/7932903055.html";
const drexel = {
  title: "Vintage MCM Drexel Desk",
  price: 450,
  location: "SOMA / south beach",
  images: ["https://images.craigslist.org/00K0K_8xQd3vYzT2m_0CI0t2_300x300.jpg"],
  postingId: "7932903055",
};

test("craigslist: a live posting is live, even if the seller's text says expired", () => {
  assert.deepEqual(classifyCraigslistPage(200, fixture("cl-live.html")), { state: "live" });
});

test("craigslist: the 404 Page Not Found page is gone", () => {
  assert.deepEqual(classifyCraigslistPage(404, fixture("cl-not-found.html")), {
    state: "gone",
    reason: "NOT_FOUND",
  });
  assert.equal(classifyCraigslistPage(410, "").state, "gone");
});

test("craigslist: removed-posting pages give the reason, at 200 or 404", () => {
  for (const status of [200, 404]) {
    assert.deepEqual(classifyCraigslistPage(status, fixture("cl-deleted.html")), {
      state: "gone",
      reason: "DELETED",
    });
    assert.deepEqual(classifyCraigslistPage(status, fixture("cl-expired.html")), {
      state: "gone",
      reason: "EXPIRED",
    });
    assert.deepEqual(classifyCraigslistPage(status, fixture("cl-flagged.html")), {
      state: "gone",
      reason: "FLAGGED",
    });
  }
});

test("craigslist: blocks, rate limits and odd pages never count as gone", () => {
  for (const [status, body] of [
    [403, fixture("cl-blocked.html")],
    [200, fixture("cl-blocked.html")],
    [429, ""],
    [503, fixture("cl-not-found.html")],
    [500, ""],
    [200, "<html><body>search results</body></html>"],
    [301, ""],
  ]) {
    const v = classifyCraigslistPage(status, body);
    assert.equal(v.state, "unknown", `HTTP ${status}`);
  }
  assert.equal(classifyCraigslistPage(403, "").blocked, true);
});

test("craigslist: its 'request has been blocked' page is a block, even with a 404", () => {
  const page =
    '<!DOCTYPE html><html><head><title>blocked</title></head><body>Your request has been blocked.' +
    '<br><br>If you have questions, please <a href="https://www.craigslist.org/contact">contact us</a></body></html>';
  for (const status of [200, 403, 404, 410]) {
    const v = classifyCraigslistPage(status, page);
    assert.equal(v.state, "unknown", `HTTP ${status}`);
    assert.equal(v.blocked, true, `HTTP ${status}`);
  }
  assert.equal(classifyCraigslistPage(404, fixture("cl-blocked.html")).state, "unknown");
  assert.equal(isBlocked(200, page), true);
  assert.equal(isBlocked(200, fixture("cl-live.html")), false);
  assert.equal(isBlocked(404, fixture("cl-not-found.html")), false);
});

test("craigslist: posting URLs", () => {
  assert.deepEqual(parseCraigslistUrl(DREXEL_URL), { site: "sfbay", postingId: "7932903055" });
  assert.equal(parseCraigslistUrl("https://example.com/listing"), null);
  assert.equal(parseCraigslistUrl("https://sfbay.craigslist.org.evil.com/x/1234567890.html"), null);
  assert.equal(parseCraigslistUrl("https://sfbay.craigslist.org/search/sss"), null);
});

test("craigslist: image keys ignore the size suffix", () => {
  assert.equal(
    craigslistImageKey("https://images.craigslist.org/00K0K_8xQd3vYzT2m_0CI0t2_600x450.jpg"),
    "00K0K_8xQd3vYzT2m_0CI0t2",
  );
  assert.equal(
    craigslistImageKey("https://images.craigslist.org/00K0K_8xQd3vYzT2m_0CI0t2_50x50c.jpg"),
    "00K0K_8xQd3vYzT2m_0CI0t2",
  );
  assert.equal(craigslistImageKey("https://d1.cloudfront.net/finds/abc.jpg"), null);
});

test("craigslist: relisting found in the RSS feed, skipping the dead posting", () => {
  const results = parseSearchResults(fixture("cl-search.rss"));
  assert.equal(results.length, 3);
  assert.equal(results[1].price, 450);
  assert.equal(results[1].location, "SOMA / south beach");
  const { match } = pickRelisting(drexel, results);
  assert.equal(parseCraigslistUrl(match.url).postingId, "7945550012");
});

test("craigslist: relisting found in the plain HTML result list", () => {
  const results = parseSearchResults(fixture("cl-search-static.html"));
  assert.equal(results.length, 2);
  const { match } = pickRelisting(drexel, results);
  assert.equal(parseCraigslistUrl(match.url).postingId, "7945550012");
});

test("craigslist: no relisting on a weak or ambiguous match", () => {
  const relist = {
    url: "https://sfbay.craigslist.org/sfc/fuo/d/x/7945550012.html",
    title: "Vintage MCM Drexel Desk",
    price: 450,
    location: "SOMA / south beach",
    image: null,
  };
  // Same title, other price, no shared photo.
  assert.equal(pickRelisting(drexel, [{ ...relist, price: 400 }]).match, null);
  // Same title and price, but another neighborhood.
  assert.equal(pickRelisting(drexel, [{ ...relist, location: "berkeley" }]).match, null);
  // Same price and photo are enough, even with a reworded title.
  assert.ok(
    pickRelisting(drexel, [
      { ...relist, title: "Drexel writing desk, walnut", image: drexel.images[0] },
    ]).match,
  );
  // Two different postings both match: don't guess.
  const two = pickRelisting(drexel, [
    relist,
    { ...relist, url: "https://sfbay.craigslist.org/sfc/fuo/d/y/7945550099.html" },
  ]);
  assert.equal(two.match, null);
  assert.match(two.why, /ambiguous/);
  // A find with no price can only match on its photo.
  assert.equal(pickRelisting({ ...drexel, price: null, images: [] }, [relist]).match, null);
});

test("craigslist: relist search words", () => {
  assert.equal(relistQuery("Vintage MCM Drexel Desk (SOMA) $450"), "vintage mcm drexel desk");
});

test("ebay: item paths from ids and URLs; placeholders are skipped", () => {
  assert.equal(ebayItemPath("v1|123456789012|0", "x"), "/buy/browse/v1/item/v1%7C123456789012%7C0");
  assert.equal(
    ebayItemPath(null, "https://www.ebay.com/itm/1967-avalon-poster/123456789012?hash=x"),
    "/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=123456789012",
  );
  assert.equal(ebayItemPath(null, "https://www.ebay.com/itm/123456789012"),
    "/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=123456789012");
  assert.equal(ebayItemPath(null, "https://example.com/listing"), null);
});

test("ebay: item responses", () => {
  const now = Date.parse("2026-11-28T00:00:00Z");
  assert.deepEqual(classifyEbayItem(200, { itemId: "v1|1|0" }, now), { state: "live" });
  assert.deepEqual(
    classifyEbayItem(200, { itemEndDate: "2026-11-01T00:00:00.000Z" }, now),
    { state: "gone", reason: "ENDED" },
  );
  assert.deepEqual(
    classifyEbayItem(200, {
      itemEndDate: "2026-12-30T00:00:00.000Z",
      estimatedAvailabilities: [{ estimatedAvailabilityStatus: "OUT_OF_STOCK" }],
    }, now),
    { state: "gone", reason: "SOLD_OUT" },
  );
  assert.deepEqual(
    classifyEbayItem(404, { errors: [{ errorId: 11001, message: "The specified item Id was not found." }] }, now),
    { state: "gone", reason: "NOT_FOUND" },
  );
  assert.equal(classifyEbayItem(404, null, now).state, "unknown"); // not eBay's own answer
  assert.equal(classifyEbayItem(429, null, now).blocked, true);
  assert.equal(classifyEbayItem(500, null, now).state, "unknown");
});

test("etsy: listing ids and states", () => {
  assert.equal(etsyListingId("etsy:1234567", "x"), "1234567");
  assert.equal(etsyListingId(null, "https://www.etsy.com/listing/1234567/omega-seamaster"), "1234567");
  assert.equal(etsyListingId(null, "https://example.com/listing"), null);
  assert.deepEqual(classifyEtsyListing(200, { state: "active" }), { state: "live" });
  assert.deepEqual(classifyEtsyListing(200, { state: "sold_out" }), { state: "gone", reason: "SOLD_OUT" });
  assert.deepEqual(classifyEtsyListing(200, { state: "expired" }), { state: "gone", reason: "EXPIRED" });
  assert.deepEqual(classifyEtsyListing(200, { state: "inactive" }), { state: "gone", reason: "ENDED" });
  assert.deepEqual(classifyEtsyListing(404, { error: "Listing not found" }), { state: "gone", reason: "NOT_FOUND" });
  assert.equal(classifyEtsyListing(404, null).state, "unknown"); // not Etsy's own answer
  assert.equal(classifyEtsyListing(200, { state: "edit" }).state, "unknown");
  assert.equal(classifyEtsyListing(403, null).blocked, true);
});

test("banner wording", () => {
  assert.equal(goneText("SOLD_OUT"), "has sold");
  assert.equal(goneText(null), null);
  assert.equal(goneText("SOMETHING_ELSE"), null);
});

// ---------------------------------------------------------------- shop pages
// Shapes seen on real shop pages (Dec 2026): Sellingantiques and Vintage &
// Rare put schema.org availability in JSON-LD; Raptis (WooCommerce) prints
// "stockstatus"; live Sellingantiques pages also contain a ">sold<" nav link.

const ld = (availability, extra = "") =>
  `<html><head><title>Item</title><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Item",
    offers: { "@type": "Offer", price: "100", availability },
  })}</script>${extra}</head><body></body></html>`;
const U = "https://shop.example/123/old-clock/";

test("shop page: schema.org availability decides", () => {
  assert.deepEqual(classifyShopPage(200, U, U, ld("https://schema.org/InStock")), { state: "live" });
  assert.deepEqual(classifyShopPage(200, U, U, ld("http://schema.org/SoldOut")), {
    state: "gone",
    reason: "SOLD_OUT",
  });
  assert.deepEqual(classifyShopPage(200, U, U, ld("OutOfStock")), { state: "gone", reason: "SOLD_OUT" });
});

test("shop page: a 'sold' nav link on a live page is not a sale", () => {
  const html = ld("https://schema.org/InStock", '<a href="/sold/">sold</a>');
  assert.equal(classifyShopPage(200, U, U, html).state, "live");
});

test("shop page: only the first Product counts, not related items", () => {
  const two = `<script type="application/ld+json">${JSON.stringify({
    "@graph": [
      { "@type": "Product", offers: { availability: "https://schema.org/SoldOut" } },
      { "@type": "Product", offers: { availability: "https://schema.org/InStock" } },
    ],
  })}</script>`;
  assert.deepEqual(classifyShopPage(200, U, U, two), { state: "gone", reason: "SOLD_OUT" });
});

test("shop page: WooCommerce stockstatus", () => {
  const woo = (s) => `<script>var x={"price":980,"stockstatus":"${s}"}</script>`;
  assert.equal(classifyShopPage(200, U, U, woo("instock")).state, "live");
  assert.deepEqual(classifyShopPage(200, U, U, woo("outofstock")), { state: "gone", reason: "SOLD_OUT" });
});

// WooCommerce core template markup (content-single-product.php), not yet
// seen on a shop's real page: written from the template, 2026-12-19.
test("shop page: WooCommerce product wrapper class", () => {
  const wrap = (s, related = "") =>
    `<html><body><div id="product-4121" class="product type-product post-4121 status-publish first ${s} product_cat-tools has-post-title">` +
    `<button type="submit" name="add-to-cart">Add</button></div>${related}</body></html>`;
  assert.equal(classifyShopPage(200, U, U, wrap("instock")).state, "live");
  assert.equal(classifyShopPage(200, U, U, wrap("onbackorder")).state, "live");
  assert.deepEqual(classifyShopPage(200, U, U, wrap("outofstock")), { state: "gone", reason: "SOLD_OUT" });
  const relatedSold = '<ul class="products"><li class="product type-product post-99 outofstock">x</li></ul>';
  assert.equal(classifyShopPage(200, U, U, wrap("instock", relatedSold)).state, "live");
  assert.equal(classifyShopPage(200, U, U, `<div>${relatedSold}</div>`).state, "unknown");
  const classFirst = '<article class="product type-product outofstock" id="product-7">x</article>';
  assert.deepEqual(classifyShopPage(200, U, U, classFirst), { state: "gone", reason: "SOLD_OUT" });
  assert.equal(classifyShopPage(200, U, U, '<div id="product-7" class="outofstock">x</div>').state, "unknown");
});

test("shop page: 404/410 gone, blocks unknown", () => {
  assert.deepEqual(classifyShopPage(404, U, U, ""), { state: "gone", reason: "NOT_FOUND" });
  assert.deepEqual(classifyShopPage(410, U, U, ""), { state: "gone", reason: "NOT_FOUND" });
  for (const st of [403, 429, 503, 520]) {
    const v = classifyShopPage(st, U, U, "");
    assert.equal(v.state, "unknown");
    assert.equal(v.blocked, true);
  }
  const cf = classifyShopPage(200, U, U, "<title>Just a moment...</title>");
  assert.equal(cf.state, "unknown");
  assert.equal(cf.blocked, true);
});

test("shop page: redirected off the listing means gone", () => {
  assert.equal(redirectedAway(U, "https://shop.example/"), true);
  assert.equal(redirectedAway("https://shop.example/clocks/old-clock", "https://shop.example/clocks"), true);
  assert.equal(redirectedAway(U, "https://shop.example/search?q=clock"), true);
  assert.equal(redirectedAway(U, "https://shop.example/123/old-clock"), false); // trailing slash only
  assert.equal(
    redirectedAway("https://s.example/products/a-clock", "https://s.example/products/a-clock-1900"),
    false,
  );
  assert.deepEqual(classifyShopPage(200, U, "https://shop.example/", ld("InStock")), {
    state: "gone",
    reason: "NOT_FOUND",
  });
});

test("shop page: title status tags, but not a SOLD sign for sale", () => {
  const t = (title) => `<html><title>${title}</title></html>`;
  assert.deepEqual(classifyShopPage(200, U, U, t("SOLD - Victorian clock | Shop")), {
    state: "gone",
    reason: "SOLD_OUT",
  });
  assert.deepEqual(classifyShopPage(200, U, U, t("Victorian clock (Reserved)")), {
    state: "gone",
    reason: "RESERVED",
  });
  assert.equal(classifyShopPage(200, U, U, t("Vintage SOLD enamel sign")).state, "unknown");
  assert.equal(classifyShopPage(200, U, U, t("Victorian clock")).state, "unknown");
});

test("shop page: per-shop sold and reserved wording", () => {
  const rules = { soldText: [/class="badge-sold"/], reservedText: [/This item is on hold/] };
  assert.deepEqual(classifyShopPage(200, U, U, '<span class="badge-sold">Sold</span>', rules), {
    state: "gone",
    reason: "SOLD_OUT",
  });
  assert.deepEqual(classifyShopPage(200, U, U, "<p>This item is on hold</p>", rules), {
    state: "gone",
    reason: "RESERVED",
  });
});

test("shopify product json", () => {
  assert.deepEqual(classifyShopifyProduct(200, { available: true }), { state: "live" });
  assert.deepEqual(classifyShopifyProduct(200, { available: false }), { state: "gone", reason: "SOLD_OUT" });
  assert.deepEqual(classifyShopifyProduct(404, null), { state: "gone", reason: "NOT_FOUND" });
  assert.equal(classifyShopifyProduct(429, null).blocked, true);
  // an ended auction lot stays "available" at its starting bid (RockPosters, 2026-12-30)
  assert.equal(isAuctionLot({ handle: "bg-1-poster", tags: "a, b" }), false);
  assert.equal(isAuctionLot({ handle: "bg-1-poster", tags: "a, WK_end_auction" }), true);
  assert.equal(isAuctionLot({ handle: "auction-x" }), true);
  const live = liveLotHandles(200, { products: [{ handle: "auction-open" }] });
  assert.deepEqual(judgeAuctionLot("auction-open", live), { state: "live" });
  assert.deepEqual(judgeAuctionLot("auction-over", live), { state: "gone", reason: "ENDED" });
  assert.equal(judgeAuctionLot("auction-over", liveLotHandles(403, null)).state, "unknown");
  const lot = { handle: "auction-y", title: "AUCTION - Y", images: [{ src: "https://x/y.jpg" }], variants: [{ price: "500", available: true }] };
  const shop = { name: "S", host: "s.com", currency: "USD" };
  assert.deepEqual(productToItem(lot, shop, { USD: 1 }), { skip: "auction ended" });
  assert.deepEqual(productToItem(lot, shop, { USD: 1 }, new Set()), { skip: "auction ended" });
  assert.ok("item" in productToItem(lot, shop, { USD: 1 }, new Set(["auction-y"])));
  assert.equal(goneText("RESERVED"), "is on hold for another buyer");
});

// ---------------------------------------------------------------- photos for the importer
import {
  imageFromPage,
  jsonLdImage,
  shopifyCatalogImages,
  shopifyHandle,
  shopifyImage,
  shopifyJsUrl,
} from "../src/lib/ingest/page-images.ts";

test("shopify: product JSON url and first image", () => {
  assert.equal(
    shopifyJsUrl("https://posterplus.com/products/some-poster-ppp042?variant=1"),
    "https://posterplus.com/products/some-poster-ppp042.js",
  );
  assert.equal(shopifyJsUrl("https://shop.example/collections/all"), null);
  assert.equal(
    shopifyImage({ featured_image: "//cdn.shopify.com/s/files/a.jpg" }, "https://posterplus.com/"),
    "https://cdn.shopify.com/s/files/a.jpg",
  );
  assert.equal(shopifyImage({ images: ["//cdn.shopify.com/b.jpg"] }, "https://x.example/"), "https://cdn.shopify.com/b.jpg");
  assert.equal(shopifyImage({}, "https://x.example/"), null);
});

test("page photo: og:image first, then JSON-LD Product image", () => {
  const pad = " ".repeat(5000);
  const og = `<meta property="og:image" content="/img/a.jpg">${pad}`;
  assert.deepEqual(imageFromPage(200, og, "https://s.example/item/1"), { image: "https://s.example/img/a.jpg" });
  const ld = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Product",
    image: [{ "@type": "ImageObject", url: "https://cdn.example/p.jpg" }],
  })}</script>${pad}`;
  assert.deepEqual(imageFromPage(200, ld, "https://s.example/"), { image: "https://cdn.example/p.jpg" });
  assert.equal(jsonLdImage(`<script type="application/ld+json">{"@type":"Product","image":"p.jpg"}</script>`, "https://s.example/a/"), "https://s.example/a/p.jpg");
});

test("page photo: says why when there isn't one", () => {
  const pad = " ".repeat(5000);
  assert.deepEqual(imageFromPage(403, "", "https://s.example/"), { why: "blocked" });
  assert.deepEqual(imageFromPage(200, "<title>Just a moment...</title>", "https://s.example/"), { why: "blocked" });
  assert.deepEqual(imageFromPage(202, "", "https://s.example/"), { why: "holding page" });
  assert.deepEqual(imageFromPage(200, "<html></html>", "https://s.example/"), { why: "holding page" });
  assert.deepEqual(imageFromPage(404, "", "https://s.example/"), { why: "gone" });
  assert.deepEqual(imageFromPage(200, `<html>${pad}</html>`, "https://s.example/"), { why: "no image on page" });
});

// ---------------------------------------------------------------- posters
import { POSTER_RULES, classifyPoster } from "../src/lib/posters.ts";

const P = (title, url = "https://shop.example/x") => classifyPoster(POSTER_RULES, { title, url });

test("posters: children, both, and parent only", () => {
  assert.deepEqual(P("1967 Fillmore concert poster, Grateful Dead").subcategories, ["rock"]);
  assert.deepEqual(P("Pan Am travel poster, 1950s").subcategories, ["air-travel", "advertising"]);
  assert.deepEqual(P("Bill Graham concert poster sponsored by Coca-Cola").subcategories, ["rock", "advertising"]);
  const film = P("For a Few Dollars More, 1965 British quad");
  assert.equal(film.poster, true);
  assert.deepEqual(film.subcategories, []);
});

test("posters: look-alikes are not posters, poster shops are", () => {
  assert.equal(P("Mahogany four poster bed, c.1840").poster, false);
  assert.equal(P("Lot of 12 vintage postcards").poster, false);
  assert.equal(P("Omega Speedmaster, ice cream dial").poster, false);
  const shop = P("Zim Lines, Enjoy Your Trip, Go By Ship", "https://posterplus.com/products/zim");
  assert.equal(shop.poster, true);
  assert.ok(shop.subcategories.includes("advertising"));
  assert.ok(shop.unsure.some((u) => u.includes("shop")));
});

test("shopify catalog: handle to first photo", () => {
  assert.equal(shopifyHandle("https://x.example/collections/new/products/Big-Poster?v=1"), "big-poster");
  const m = shopifyCatalogImages(
    { products: [{ handle: "Big-Poster", images: [{ src: "//cdn.shopify.com/a.jpg" }] }, { handle: "none", images: [] }] },
    "https://x.example",
  );
  assert.equal(m.get("big-poster"), "https://cdn.shopify.com/a.jpg");
  assert.equal(m.has("none"), false);
});

// ---------------------------------------------------------------- category suggestions
import { themeCounts, themeOf, slugOf, keyOf, labelOf } from "../src/lib/children.ts";
import { placeInDraft, draftCounts } from "../src/lib/category-draft.ts";
import { orderTree, descendantKeys, pathLabel } from "../src/lib/categories.ts";

test("suggestions: counted across categories, only the feeder moves", () => {
  assert.equal(themeOf({ title: "Leica M2, chrome body" }), "cameras");
  assert.equal(themeOf({ title: "Anything", theme: "Clocks" }), "clocks");
  assert.equal(slugOf("rare books"), "rare-books");
  assert.equal(keyOf("rare books"), "RARE_BOOKS");
  assert.equal(labelOf("rare-books"), "Rare Books");
  const cfg = { threshold: 3, examples: 5, moveFrom: ["CURIOSITIES"], ignoreThemes: ["advertising posters"] };
  const items = [
    { category: "CURIOSITIES", title: "Staffordshire dog", theme: "ceramics" },
    { category: "CURIOSITIES", title: "Worcester vase", theme: "ceramics" },
    { category: "PETROLIANA", title: "Beauty Shoppe porcelain sign", theme: "ceramics" },
  ];
  const [c] = themeCounts(items, [], cfg);
  assert.deepEqual([c.theme, c.count, c.movable, c.breakdown], ["ceramics", 3, 2, { CURIOSITIES: 2, PETROLIANA: 1 }]);
  assert.deepEqual(themeCounts(items, [{ key: "CERAMICS", slug: "ceramics", theme: null }], cfg), []);
  assert.deepEqual(themeCounts(items, [], { ...cfg, threshold: 4 }), []);
});

test("draft tree: keywords beat shops, needShop keeps antiques apart", () => {
  assert.equal(placeInDraft({ title: "Gino Sarfatti floor lamp", url: "https://www.pamono.com/x" }).key, "LIGHTING");
  assert.equal(placeInDraft({ title: "Something odd", url: "https://www.pamono.com/x" }).key, "DESIGN");
  assert.equal(placeInDraft({ title: "Georgian oak bureau", url: "https://www.sellingantiques.co.uk/1" }).key, "ANTIQUE_FURNITURE");
  assert.equal(placeInDraft({ title: "Ms. Pac-Man cocktail table", url: "https://vintagearcade.net/a" }).key, "ARCADE_PINBALL");
  assert.equal(placeInDraft({ title: "Plain thing", url: "https://nowhere.example/" }), null);
  const { counts, unplaced } = draftCounts([{ title: "Leica M2" }, { title: "Plain thing" }]);
  assert.equal(counts.find((c) => c.node.key === "CAMERAS").total, 1);
  assert.deepEqual(unplaced, ["Plain thing"]);
});

test("category tree helpers", () => {
  const rows = [
    { key: "P", label: "Posters", parentKey: null },
    { key: "R", label: "Rock", parentKey: "P" },
    { key: "A", label: "Advertising", parentKey: "P" },
    { key: "C", label: "Curiosities", parentKey: null },
  ];
  assert.deepEqual(orderTree(rows).map((r) => r.key), ["C", "P", "A", "R"]);
  assert.deepEqual(descendantKeys(rows, "P").sort(), ["A", "P", "R"]);
  assert.equal(pathLabel(rows.map((r) => ({ ...r, slug: "", blurb: "", theme: null, sortOrder: 0 })), "R"), "Posters › Rock");
});

// ---------------------------------------------------------------- hot finds
import { hotScore, rankHot } from "../src/lib/hot.ts";

test("hot finds: decay, too-late last, newest breaks ties", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const ago = (h) => new Date(now.getTime() - h * 36e5);
  const f = (id, score, hoursAgo, live = true) => ({ id, score, createdAt: ago(hoursAgo), live });
  const finds = [
    f("old-popular", 3, 24 * 30), // a month old, a few votes
    f("fresh", 0, 1), // brand new, no votes yet
    f("day-voted", 4, 24),
    f("sold-hot", 20, 1, false), // highly voted but too late
    f("expired", 0, 2, false),
    f("tie-older", 0, 5),
    f("tie-newer", 0, 5),
    f("downvoted", -3, 1),
  ];
  finds[6].createdAt = new Date(finds[5].createdAt.getTime() + 1000); // newer by a second, same hour bucket
  const ranked = rankHot(finds, (x) => x.live, now, 10).map((x) => x.id);

  // Every available find comes before every sold/expired one.
  const firstGone = ranked.findIndex((id) => id === "sold-hot" || id === "expired");
  assert.ok(ranked.slice(firstGone).every((id) => id === "sold-hot" || id === "expired"), ranked.join(","));
  assert.deepEqual(ranked.slice(firstGone), ["sold-hot", "expired"]);
  // A fresh unvoted find beats a month-old one with votes; votes still count within a day.
  assert.ok(ranked.indexOf("fresh") < ranked.indexOf("old-popular"));
  assert.ok(ranked.indexOf("day-voted") < ranked.indexOf("old-popular"));
  assert.ok(hotScore(4, ago(1), now) > hotScore(0, ago(1), now));
  // Equal votes, near-equal age: the newer one first.
  assert.ok(ranked.indexOf("tie-newer") < ranked.indexOf("tie-older"));
  // Net-downvoted sinks below unvoted available finds but stays above too-late ones.
  assert.ok(ranked.indexOf("downvoted") > ranked.indexOf("tie-older"));
  assert.ok(ranked.indexOf("downvoted") < firstGone);
  // Exact ties fall back to newest first.
  const same = [f("a", 0, 3), f("b", 0, 3)];
  same[1].createdAt = same[0].createdAt;
  same[0].createdAt = new Date(same[0].createdAt.getTime() - 1);
  assert.deepEqual(rankHot(same, () => true, now).map((x) => x.id), ["b", "a"]);
});

// ---------------------------------------------------------------- shop feeds
import { parseRobots, isAllowed } from "../src/lib/feeds/robots.ts";
import {
  productToItem,
  newestFirst,
  isRecent,
  externalIdOf,
  isBlock,
  retryAfterMs,
  marketplaceStatus,
} from "../src/lib/feeds/shopify.ts";

test("feeds: robots.txt groups, wildcards, longest match", () => {
  const txt = `# Shopify
User-agent: *
Disallow: /admin
Disallow: /*.json$
Allow: /products.json
Disallow: /collections/*sort_by*
Crawl-delay: 5

User-agent: NotNewBot
User-agent: OtherBot
Disallow: /secret
`;
  const any = parseRobots(txt, "SomeBot/2.0");
  assert.equal(any.crawlDelaySec, 5);
  assert.equal(isAllowed(any, "/products.json?limit=250&page=1"), true);
  assert.equal(isAllowed(any, "/cart.json"), false);
  assert.equal(isAllowed(any, "/collections/all?sort_by=price"), false);
  assert.equal(isAllowed(any, "/admin/x"), false);
  const mine = parseRobots(txt, "NotNewBot/1.0 (+https://notnew.com/about)");
  assert.equal(isAllowed(mine, "/admin"), true); // our own group replaces "*"
  assert.equal(isAllowed(mine, "/secret/a"), false);
  assert.equal(isAllowed(parseRobots("User-agent: *\nDisallow: /\n", "NotNewBot/1.0"), "/products.json"), false);
  assert.equal(isAllowed(parseRobots("", "NotNewBot/1.0"), "/products.json"), true);
});

test("feeds: Shopify product to inbox item", () => {
  const shop = { name: "Analog Shift", host: "analogshift.com", currency: "USD", minPriceUsd: 100 };
  const p = {
    handle: "omega-seamaster-1966",
    title: " Omega Seamaster 300 ",
    product_type: "Watch",
    vendor: "Omega",
    variants: [{ price: "4800.00", available: true }],
    images: [{ src: "//cdn.shopify.com/a.jpg" }],
  };
  assert.deepEqual(productToItem(p, shop, { USD: 1 }), {
    item: {
      url: "https://analogshift.com/products/omega-seamaster-1966",
      title: "Omega Seamaster 300",
      price: "4800.00 USD",
      shop: "Analog Shift",
      imageUrl: "https://cdn.shopify.com/a.jpg",
      note: "Watch · Omega",
      category: null,
    },
  });
  assert.deepEqual(productToItem({ ...p, variants: [{ price: "10", available: false }] }, shop, {}), { skip: "unavailable" });
  assert.deepEqual(productToItem({ ...p, images: [] }, shop, {}), { skip: "no image" });
  assert.deepEqual(productToItem({ ...p, variants: [{ price: "29.00", available: true }] }, shop, { USD: 1 }), { skip: "too cheap" });
  assert.deepEqual(productToItem({ ...p, handle: undefined }, shop, {}), { skip: "incomplete" });
  // Cheapest available variant is the price; sold-out variants don't count.
  const multi = productToItem({ ...p, variants: [{ price: "90", available: false }, { price: "150", available: true }] }, shop, { USD: 1 });
  assert.equal(multi.item.price, "150.00 USD");
});

test("feeds: recency, order, dedupe key, blocks, Retry-After, marketplace keys", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const a = { published_at: "2026-12-12T00:00:00Z" };
  const b = { published_at: "2026-10-01T00:00:00Z" };
  const c = { created_at: "2026-12-13T00:00:00Z", published_at: null };
  const republished = { created_at: "2020-02-26T00:00:00Z", published_at: "2026-12-11T00:00:00Z" };
  assert.equal(isRecent(republished, now, 21), false);
  assert.deepEqual(newestFirst([b, a, c]), [c, a, b]);
  assert.equal(isRecent(a, now, 21), true);
  assert.equal(isRecent(b, now, 21), false);
  assert.equal(isRecent({}, now, 21), false);
  assert.equal(externalIdOf("https://www.Retrospekt.com/products/SX-70/?x=1"), "retrospekt.com/products/sx-70");
  assert.equal(externalIdOf("https://www.analogshift.com/collections/watches/products/ug-1"), "analogshift.com/products/ug-1");
  assert.equal(isBlock(429, ""), true);
  assert.equal(isBlock(403, ""), true);
  assert.equal(isBlock(200, '{"products":[]}'), false);
  assert.equal(isBlock(200, "<html><script src=/cdn-cgi/challenge-platform/x>"), true);
  assert.equal(isBlock(404, ""), false);
  assert.equal(retryAfterMs("12", now, 30000, 120000), 12000);
  assert.equal(retryAfterMs("999", now, 30000, 120000), 120000);
  assert.equal(retryAfterMs(null, now, 30000, 120000), 30000);
  assert.equal(retryAfterMs("Sun, 13 Dec 2026 12:01:00 GMT", now, 30000, 120000), 60000);
  const cfg = { ebay: { needs: ["EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET"], what: "e" }, etsy: { needs: ["ETSY_API_KEY"], what: "t" } };
  assert.deepEqual(
    marketplaceStatus(cfg, { EBAY_CLIENT_ID: "x", EBAY_CLIENT_SECRET: " ", ETSY_API_KEY: "" }).map((m) => [m.name, m.ready, m.missing]),
    [["ebay", false, ["EBAY_CLIENT_SECRET"]], ["etsy", false, ["ETSY_API_KEY"]]],
  );
});

// ---------------------------------------------------------------- photo gate
import { isPhotoUrl, hasPhoto } from "../src/lib/photos.ts";

test("photo gate: only http(s) URLs count as photos", () => {
  const gif = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAI=";
  assert.equal(isPhotoUrl("https://d7jzlaz8wbvp3.cloudfront.net/finds/a.jpg"), true);
  assert.equal(isPhotoUrl("http://example.org/a.jpg"), true);
  assert.equal(isPhotoUrl(gif), false);
  assert.equal(isPhotoUrl(""), false);
  assert.equal(isPhotoUrl("  "), false);
  assert.equal(isPhotoUrl(null), false);
  assert.equal(isPhotoUrl("/finds/a.jpg"), false);
  assert.equal(hasPhoto({ images: [gif], sourceImages: [] }), false); // the Wikkelsø chair
  assert.equal(hasPhoto({ images: [], sourceImages: [] }), false);
  assert.equal(hasPhoto({ images: [], sourceImages: ["https://i.ebayimg.com/x.jpg"] }), true);
  assert.equal(hasPhoto({ images: [gif, "https://cdn/x.jpg"], sourceImages: [] }), true);
});

// ---------------------------------------------------------------- user category suggestions
import { cleanName, existingFor, readSuggestion, underLimit, groupSuggestions, groupKeyOf } from "../src/lib/user-suggestions.ts";

test("user suggestions: names, existing matches, validation", () => {
  const cats = [
    { key: "CURIOSITIES", slug: "curiosities", label: "Curiosities" },
    { key: "GAMES_TOYS", slug: "games-toys", label: "Games & Toys" },
    { key: "CAMERAS", slug: "cameras", label: "Cameras" },
  ];
  assert.equal(cleanName("  Café   Racers!! "), "Café Racers");
  assert.equal(cleanName("<b>x</b>"), "b x b");
  assert.equal(cleanName("!! ?"), null);
  assert.equal(cleanName("a".repeat(60)).length, 40);
  assert.equal(existingFor("games and toys", cats), "GAMES_TOYS");
  assert.equal(existingFor("CAMERAS", cats), "CAMERAS");
  assert.equal(existingFor("Typewriters", cats), null);
  // A typed name that matches an existing category becomes a move suggestion.
  assert.deepEqual(readSuggestion({ to: "", name: "cameras", parent: "" }, cats, "CURIOSITIES"), {
    ok: true, targetKey: "CAMERAS", name: null, parentKey: null, groupKey: "cat:CAMERAS",
  });
  assert.deepEqual(readSuggestion({ to: "", name: "Typewriters", parent: "CURIOSITIES" }, cats, "CURIOSITIES"), {
    ok: true, targetKey: null, name: "Typewriters", parentKey: "CURIOSITIES", groupKey: "new:typewriters",
  });
  assert.equal(readSuggestion({ to: "CAMERAS", name: "", parent: "" }, cats, "CAMERAS").ok, false);
  assert.equal(readSuggestion({ to: "NOPE", name: "", parent: "" }, cats, "CAMERAS").ok, false);
  assert.equal(readSuggestion({ to: "", name: "Typewriters", parent: "NOPE" }, cats, "CAMERAS").ok, false);
  assert.equal(readSuggestion({ to: "", name: "", parent: "" }, cats, "CAMERAS").ok, false);
  assert.equal(underLimit(9, 10), true);
  assert.equal(underLimit(10, 10), false);
  assert.equal(groupKeyOf({ targetKey: null, name: "Typewriters" }), "new:typewriters");
});

test("user suggestions: grouped by name with counts and suggesters", () => {
  const t = (m) => new Date(Date.UTC(2026, 11, 13, 0, m));
  const row = (id, groupKey, findId, username, m, extra = {}) => ({
    id, groupKey, targetKey: null, name: "Typewriters", parentKey: null, findId, findTitle: findId, findCategory: "CURIOSITIES", username, createdAt: t(m), ...extra,
  });
  const groups = groupSuggestions([
    row("1", "new:typewriters", "f1", "ann", 1, { parentKey: "CURIOSITIES" }),
    row("2", "new:typewriters", "f2", "bob", 2, { name: "typewriters", parentKey: "DESIGN" }),
    row("3", "new:typewriters", "f1", "cy", 3, { parentKey: "DESIGN" }),
    row("4", "cat:CAMERAS", "f9", "ann", 9, { targetKey: "CAMERAS", name: null }),
  ]);
  assert.deepEqual(groups.map((g) => [g.groupKey, g.count]), [["new:typewriters", 3], ["cat:CAMERAS", 1]]);
  assert.deepEqual(groups[0].users, ["ann", "bob", "cy"]);
  assert.deepEqual(groups[0].finds.map((f) => f.id), ["f1", "f2"]);
  assert.equal(groups[0].parentKey, "DESIGN"); // most suggested parent
  assert.equal(groups[0].name, "Typewriters"); // as first typed
});

// ---------------------------------------------------------------- hot finds variety + featured
import { variedHot, capped, interleave, weightedShuffle } from "../src/lib/hot.ts";

// mulberry32: a small seeded random for repeatable tests.
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

test("hot variety: caps, interleave, too-late last, changes on reload", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  let n = 0;
  const mk = (category, shop, hoursAgo, live = true, score = 0) => ({
    id: `f${n++}`, category, sourceSite: "OTHER", sourceName: shop, score, live,
    createdAt: new Date(now.getTime() - hoursAgo * 36e5),
  });
  // A moderator approved a batch of 20 arcade machines from one shop just now.
  const finds = [
    ...Array.from({ length: 20 }, (_, i) => mk("ARCADE", "Vintage Arcade", i * 0.01)),
    ...["WATCHES", "CAMERAS", "POSTERS", "MUSIC", "DESIGN", "BOOKS"].flatMap((c, j) =>
      Array.from({ length: 5 }, (_, i) => mk(c, `${c} shop ${i % 3}`, 2 + j + i)),
    ),
    mk("WATCHES", "Gone shop", 0, false, 50),
  ];
  const out = variedHot(finds, (f) => f.live, now, 24, seeded(7));
  assert.equal(out.length, 24);
  const count = (key) => out.reduce((m, f) => m.set(key(f), (m.get(key(f)) ?? 0) + 1), new Map());
  assert.ok(Math.max(...count((f) => f.category).values()) <= 4);
  assert.ok(Math.max(...count((f) => f.sourceName).values()) <= 4);
  assert.ok(out.every((f) => f.live), "the sold one stays out while 24 live ones exist");
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].category, out[i - 1].category, `neighbours ${i}`);
  const again = variedHot(finds, (f) => f.live, now, 24, seeded(99));
  assert.notDeepEqual(out.map((f) => f.id), again.map((f) => f.id));

  // Too-late finds still come after every available one when they are needed.
  const few = [mk("A", "s1", 1), mk("B", "s2", 2), mk("C", "s3", 0, false, 99)];
  assert.deepEqual(variedHot(few, (f) => f.live, now, 24, seeded(1)).map((f) => f.live), [true, true, false]);
});

test("hot variety: better scored lead on average", () => {
  const ranked = Array.from({ length: 60 }, (_, i) => i);
  const rand = seeded(3);
  let topInFirst6 = 0;
  for (let k = 0; k < 400; k++) if (weightedShuffle(ranked, 60, 4, rand, 2).slice(0, 6).includes(0)) topInFirst6++;
  let lastInFirst6 = 0;
  for (let k = 0; k < 400; k++) if (weightedShuffle(ranked, 60, 4, rand, 2).slice(0, 6).includes(59)) lastInFirst6++;
  assert.ok(topInFirst6 > 300, `best in top 6: ${topInFirst6}/400`);
  assert.ok(lastInFirst6 < 20, `worst in top 6: ${lastInFirst6}/400`);
  assert.deepEqual(weightedShuffle([1, 2, 3, 4], 2, 4, seeded(1)).slice(2), [3, 4]); // past the pool keeps order
});

test("hot variety helpers: caps top up when short; interleave keeps order otherwise", () => {
  const f = (id, category, shop = id) => ({ id, category, sourceSite: "OTHER", sourceName: shop, score: 0, createdAt: new Date(0) });
  const allA = [f("1", "A"), f("2", "A"), f("3", "A")];
  assert.deepEqual(capped(allA, 3, 1, 4).map((x) => x.id), ["1", "2", "3"]);
  // Short of categories: the top-up still spreads shops.
  const fewCats = [f("1", "A", "s1"), f("2", "A", "s1"), f("3", "A", "s2"), f("4", "A", "s1"), f("5", "A", "s3")];
  assert.deepEqual(capped(fewCats, 3, 1, 1).map((x) => x.id), ["1", "3", "5"]);
  assert.deepEqual(capped([f("1", "A"), f("2", "A"), f("3", "B")], 2, 1, 4).map((x) => x.id), ["1", "3"]);
  assert.deepEqual(capped([f("1", "A", "s"), f("2", "B", "s"), f("3", "C")], 2, 4, 1).map((x) => x.id), ["1", "3"]);
  assert.deepEqual(interleave([f("1", "A"), f("2", "A"), f("3", "B"), f("4", "C")]).map((x) => x.id), ["1", "3", "2", "4"]);
});

// ---------------------------------------------------------------- on-demand suggestion check
import { suggestionDiff } from "../src/lib/suggest-diff.ts";

test("suggestion check: counts only themes that newly show up", () => {
  const prev = [
    { theme: "cameras", status: "OPEN", count: 23 }, // still shown: not new
    { theme: "ceramics", status: "OPEN", count: 0 }, // fell under before, back now: new
    { theme: "clocks", status: "DISMISSED", count: 18 }, // dismissed stays dismissed
    { theme: "pens", status: "CREATED", count: 20 }, // already a category
    { theme: "radios", status: "OPEN", count: 16 }, // under the threshold now: dropped
  ];
  const { newlyShown, dropped } = suggestionDiff(prev, ["cameras", "ceramics", "clocks", "pens", "typewriters"], 15);
  assert.deepEqual(newlyShown, ["ceramics", "typewriters"]);
  assert.deepEqual(dropped, ["radios"]);
  assert.deepEqual(suggestionDiff([], [], 15), { newlyShown: [], dropped: [] });
});

// ---------------------------------------------------------------- favorite categories
import { splitFavorites, optionGroups, mutedScope } from "../src/lib/favorites.ts";

test("favorites: listed first under a heading, the full list after as before", () => {
  const all = [
    { key: "AUTOMOTIVE", label: "Automotive" },
    { key: "CAMERAS", label: "Cameras" },
    { key: "POSTERS", label: "Posters" },
    { key: "POSTERS_ROCK", label: "Posters › Rock" },
  ];
  // Favorites keep the tree's order, not the order they were starred.
  assert.deepEqual(splitFavorites(all, ["POSTERS_ROCK", "CAMERAS"]).favorites.map((c) => c.key), ["CAMERAS", "POSTERS_ROCK"]);
  const groups = optionGroups(all, ["POSTERS_ROCK", "CAMERAS"]);
  assert.deepEqual(groups.map((g) => [g.label, g.options.length]), [["Favorites", 2], ["All categories", 4]]);
  // Signed out or nothing starred: one plain list, unchanged.
  assert.deepEqual(optionGroups(all, []), [{ label: null, options: all }]);
  // A starred key that no longer exists is ignored.
  assert.deepEqual(optionGroups(all, ["GONE"]), [{ label: null, options: all }]);
  // Excluding the find's current category (suggest form) drops it from both groups.
  const ex = optionGroups(all, ["CAMERAS", "POSTERS"], "CAMERAS");
  assert.deepEqual(ex.map((g) => g.options.map((o) => o.key)), [["POSTERS"], ["AUTOMOTIVE", "POSTERS", "POSTERS_ROCK"]]);
  assert.deepEqual(optionGroups(all, ["CAMERAS"], "CAMERAS"), [{ label: null, options: all.filter((c) => c.key !== "CAMERAS") }]);
});

// ---------------------------------------------------------------- hot finds: favorites bias
import { favoriteScope, variedHotFor } from "../src/lib/hot.ts";
import RELATED from "../config/related-categories.json" with { type: "json" };

const TREE = [
  { key: "AUTOMOTIVE", parentKey: null },
  { key: "GARAGE_TOOLS", parentKey: null },
  { key: "MOTORCYCLES", parentKey: null },
  { key: "WATCHES", parentKey: null },
  { key: "ANTIQUES", parentKey: null },
  { key: "CLOCKS_INSTRUMENTS", parentKey: "ANTIQUES" },
  { key: "PENS", parentKey: "ANTIQUES" },
  { key: "POSTERS", parentKey: null },
  { key: "POSTERS_ROCK", parentKey: "POSTERS", slug: "rock" },
  { key: "POSTERS_ADVERTISING", parentKey: "POSTERS", slug: "advertising" },
  { key: "CURIOSITIES", parentKey: null },
  { key: "CAMERAS", parentKey: null },
];

test("favorites scope: Chris's examples are related", () => {
  const sorted = (s) => [...s].sort();
  let s = favoriteScope(TREE, ["AUTOMOTIVE"], RELATED.related);
  assert.deepEqual(sorted(s.fav.keys), ["AUTOMOTIVE"]);
  assert.deepEqual(sorted(s.rel.keys), ["GARAGE_TOOLS", "MOTORCYCLES"]);
  s = favoriteScope(TREE, ["POSTERS_ROCK"], RELATED.related);
  assert.deepEqual(sorted(s.rel.keys), ["POSTERS", "POSTERS_ADVERTISING"]); // rock posters -> all posters
  s = favoriteScope(TREE, ["WATCHES"], RELATED.related);
  assert.deepEqual(sorted(s.rel.keys), ["CLOCKS_INSTRUMENTS"]);
  s = favoriteScope(TREE, ["POSTERS"], RELATED.related);
  assert.deepEqual(sorted(s.fav.keys), ["POSTERS", "POSTERS_ADVERTISING", "POSTERS_ROCK"]); // a parent covers its children
  assert.deepEqual(sorted(s.rel.keys), []);
  assert.deepEqual(sorted(favoriteScope(TREE, ["GONE"], RELATED.related).fav.keys), []);
  assert.deepEqual(sorted(favoriteScope(TREE, ["POSTERS_ROCK"], RELATED.related).fav.slugs), ["rock"]);
});

test("hot finds favorites: half from favorites, related tops up, rest the usual mix", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  let n = 0;
  const mk = (category, shopNo, hoursAgo, live = true) => ({
    id: `f${n++}`, category, sourceSite: "OTHER", sourceName: `${category}-${shopNo % 4}`, score: 0, live,
    createdAt: new Date(now.getTime() - hoursAgo * 36e5),
  });
  const many = (category, count, start) => Array.from({ length: count }, (_, i) => mk(category, i, start + i));
  const base = [...many("CURIOSITIES", 40, 0), ...many("CAMERAS", 10, 1), ...many("POSTERS_ADVERTISING", 10, 2), ...many("PENS", 10, 3)];
  const live = (f) => f.live;
  const inCats = (out, cats) => out.filter((f) => cats.includes(f.category)).length;

  // Plenty of favorites: 12 of 24 from them, though they're older than the rest.
  const withAuto = [...base, ...many("AUTOMOTIVE", 30, 50)];
  const a = variedHotFor(withAuto, live, favoriteScope(TREE, ["AUTOMOTIVE"], RELATED.related), now, 24, seeded(4));
  assert.equal(a.length, 24);
  assert.equal(inCats(a, ["AUTOMOTIVE"]), 12);

  // Few favorites: related categories fill the rest of the half.
  const fewAuto = [...base, ...many("AUTOMOTIVE", 5, 50), ...many("GARAGE_TOOLS", 4, 60), ...many("MOTORCYCLES", 10, 70)];
  const b = variedHotFor(fewAuto, live, favoriteScope(TREE, ["AUTOMOTIVE"], RELATED.related), now, 24, seeded(4));
  assert.equal(inCats(b, ["AUTOMOTIVE"]), 5);
  assert.equal(inCats(b, ["AUTOMOTIVE", "GARAGE_TOOLS", "MOTORCYCLES"]), 12);
  // The other half keeps the usual caps.
  for (const c of ["CURIOSITIES", "CAMERAS", "PENS", "POSTERS_ADVERTISING"]) assert.ok(inCats(b, [c]) <= 4, c);

  // Rock posters favored, none exist: all posters stand in.
  const c = variedHotFor(base, live, favoriteScope(TREE, ["POSTERS_ROCK"], RELATED.related), now, 24, seeded(4));
  assert.equal(inCats(c, ["POSTERS_ADVERTISING"]), 10);
  // Rock posters are filed under Posters with a "rock" tag: those count as the favorite.
  const tagged = [...base, ...many("POSTERS", 6, 80).map((f) => ({ ...f, subcategories: ["rock"] })), ...many("POSTERS", 8, 90)];
  const rock = variedHotFor(tagged, live, favoriteScope(TREE, ["POSTERS_ROCK"], RELATED.related), now, 24, seeded(4));
  assert.equal(rock.filter((f) => f.subcategories?.includes("rock")).length, 6);
  assert.equal(inCats(rock, ["POSTERS", "POSTERS_ADVERTISING"]), 12); // the other 6 of the half: all posters

  // Sold or expired still last, and no favorites means the normal list.
  const d = variedHotFor([...withAuto, mk("AUTOMOTIVE", 0, 0, false)], live, favoriteScope(TREE, ["AUTOMOTIVE"], RELATED.related), now, 30, seeded(4));
  assert.equal(d[d.length - 1].live, true, "30 live ones exist, so the sold one doesn't show");
  const e = variedHotFor(withAuto, live, favoriteScope(TREE, [], RELATED.related), now, 24, seeded(4));
  assert.deepEqual(e.map((f) => f.id), variedHot(withAuto, live, now, 24, seeded(4)).map((f) => f.id));
  // Neighbours still differ where possible.
  let same = 0;
  for (let i = 1; i < a.length; i++) if (a[i].category === a[i - 1].category) same++;
  assert.ok(same <= 2, `same-category neighbours: ${same}`);
});

// ---------------------------------------------------------------- music keyword rules
import { themeOf as themeOfMusic } from "../src/lib/children.ts";

test("keyword rules: keyboards beat guitars, bare 'bass' and amplifiers aren't guitars", () => {
  const t = (title) => themeOfMusic({ title });
  for (const title of [
    "Mellotron M400",
    "Custom Moog modular rig",
    "Roland TR-909 drum machine",
    "Yamaha CP-70 electric grand",
    "Vox Continental organ (UK)",
    "Moog Rogue synthesizer",
    "Seil PX synthesizer",
    "Hohner Bass 3 keyboard",
    "Fender Rhodes Mark I stage piano",
    "Hammond B3 with Leslie",
  ]) assert.equal(t(title), "keyboards", title);
  for (const title of [
    "Gibson ES-300, sunburst",
    "Fender Stratocaster with matching tweed Twin amp",
    "1962 Fender Precision Bass",
    "Rickenbacker 4001 bass guitar",
    "Danelectro Longhorn Guitarlin Model 4123 Semi-Hollow Body Electric Guitar (1960)",
    "Michael-Hull Bassamp Large Combo Tube Amplifier (1948)",
    "1963 Ampeg B-15NB Portaflex",
    "1959 Fender Bassman 5F6-A",
    'Fat Jimmy "Jimmy James" amp head and 1x12 cab',
  ]) assert.equal(t(title), "guitars", title);
  for (const title of [
    "Emotiva MPS-2 // Preowned / Solid State 7 Channel Amplifier / 200 wpc",
    "McIntosh MC275 tube amplifier",
    "Sanyo MGP9 portable cassette player",
    "Technics SL-1200 turntable",
  ]) assert.equal(t(title), "hifi", title);
  assert.equal(t("Striped bass fishing lure, 1920s"), null); // "bass" alone is no longer a guitar
  assert.equal(t("Beatles Abbey Road LP, first press"), "records");
});

// ---------------------------------------------------------------- focus keyword rules
import importRules from "../config/import-finds.json" with { type: "json" };
import { hasKeyword as hasKw } from "../src/lib/posters.ts";

test("keyword rules: cars, scooters, lamps, jet age and tin toys get their own categories", () => {
  const norm = (s) => ` ${s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9&:+-]+/g, " ").trim()} `;
  const cat = (title) => importRules.categories.find((r) => r.keywords.some((k) => hasKw(norm(title), k)))?.category ?? "CURIOSITIES";
  const cases = {
    "1959 Porsche 356 Convertible D, Meissen Blue": "AUTOMOTIVE",
    "1958 BMW Isetta, blue and gray": "AUTOMOTIVE",
    "1964 Citroen DS convertible, indigo blue": "AUTOMOTIVE",
    "1964 Vespa 125": "MOTORCYCLES",
    "1960 Lambretta 150 Li": "MOTORCYCLES",
    "Septima 5 ceiling lamp by Poul Henningsen for Louis Poulsen": "LIGHTING",
    "10-light Sputnik chandelier by Lobmeyr": "LIGHTING",
    "Japanese battery tin space robot with guns": "GAMES_TOYS",
    "Sonicon Rocket tin toy by Modern Toys, Japan, with box": "TOYS_TIN_WINDUP",
    "Space age daybed by Marc Berthier for Roche Bobois": "MID_CENTURY_MODERN",
    "Pan Am Jet Clipper inaugural flight rocks glass": "MID_CENTURY_MODERN",
  };
  for (const [title, want] of Object.entries(cases)) assert.equal(cat(title), want, title);
});

test("keyword rules: strats, archtops and pedals are guitars", () => {
  for (const title of ["GVCG '57 Black Strat", "1950s Leven / Carlo Robelli archtop", "Vox Satchurator pedal signed by Joe Satriani"])
    assert.equal(themeOfMusic({ title }), "guitars", title);
});

// ---------------------------------------------------------------- image size floor
import { imageSize, fillsCanvas } from "../src/lib/image-size.ts";

test("imageSize reads pixel size from the first bytes of each format", () => {
  const u8 = (...parts) => Uint8Array.from(parts.flat());
  const s = (t) => [...t].map((c) => c.charCodeAt(0));
  const be32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const le16 = (n) => [n & 255, n >> 8];
  const le24 = (n) => [n & 255, (n >> 8) & 255, n >> 16];
  const png = u8([0x89], s("PNG\r\n\x1a\n"), be32(13), s("IHDR"), be32(1200), be32(900));
  assert.deepEqual(imageSize(png), { width: 1200, height: 900, type: "png" });
  assert.deepEqual(imageSize(u8(s("GIF89a"), le16(640), le16(480))), { width: 640, height: 480, type: "gif" });
  // JPEG: SOI, an APP0 segment to skip, then SOF0 with height 456, width 608.
  const jpeg = u8([0xff, 0xd8, 0xff, 0xe0, 0, 16], new Array(14).fill(0), [0xff, 0xc0, 0, 17, 8, 456 >> 8, 456 & 255, 608 >> 8, 608 & 255, 3], new Array(9).fill(0));
  assert.deepEqual(imageSize(jpeg), { width: 608, height: 456, type: "jpeg" });
  assert.equal(imageSize(jpeg.subarray(0, 12)), null); // not enough bytes yet
  const vp8x = u8(s("RIFF"), [0, 0, 0, 0], s("WEBPVP8X"), [10, 0, 0, 0], [0, 0, 0, 0], le24(1999), le24(1499));
  assert.deepEqual(imageSize(vp8x), { width: 2000, height: 1500, type: "webp" });
  const avif = u8([0, 0, 0, 24], s("ftypavif"), new Array(12).fill(0), [0, 0, 0, 20], s("ispe"), [0, 0, 0, 0], be32(800), be32(600));
  assert.deepEqual(imageSize(avif), { width: 800, height: 600, type: "avif" });
  assert.equal(imageSize(u8(s("<html>not an image"))), null);
});

test("fillsCanvas needs both width and height (photos are cropped to fill, never enlarged)", () => {
  const tile = { minWidth: 608, minHeight: 456 };
  assert.equal(fillsCanvas({ width: 608, height: 456 }, tile), true);
  assert.equal(fillsCanvas({ width: 1000, height: 1000 }, tile), true);
  assert.equal(fillsCanvas({ width: 1200, height: 400 }, tile), false); // too short: a 4:3 tile would enlarge it
  assert.equal(fillsCanvas({ width: 500, height: 800 }, tile), false);
});

// ---------------------------------------------------------------- country of origin
import { inferCountry, isInternational, flagEmoji, countryName, normalizeCountry, countryFromPlace } from "../src/lib/country.ts";

test("country: codes, flags and what counts as international", () => {
  assert.equal(normalizeCountry("uk"), "GB");
  assert.equal(normalizeCountry("fr"), "FR");
  assert.equal(normalizeCountry("XX"), null);
  assert.equal(normalizeCountry("France"), null);
  assert.equal(flagEmoji("GB"), "🇬🇧");
  assert.equal(countryName("JP"), "Japan");
  assert.equal(isInternational("GB"), true);
  assert.equal(isInternational("US"), false);
  assert.equal(isInternational(null), false); // unknown is not flagged
});

test("country: inferred most-specific first (listing, shop, place, domain, currency)", () => {
  assert.equal(inferCountry({ given: "IT", shop: "GB", url: "https://x.co.uk/a" }), "IT");
  assert.equal(inferCountry({ shop: "NL", url: "https://x.fr/a" }), "NL");
  assert.equal(inferCountry({ place: "Paris, France", url: "https://x.com" }), "FR");
  assert.equal(inferCountry({ url: "https://antikbar.co.uk/products/x" }), "GB");
  assert.equal(inferCountry({ url: "https://shop.example.com/x", currency: "JPY" }), "JP");
  assert.equal(inferCountry({ url: "https://shop.example.com/x", currency: "EUR" }), null); // EUR alone says nothing
  assert.equal(countryFromPlace("Austin, TX"), "US");
  assert.equal(countryFromPlace("London, UK"), "GB");
  assert.equal(countryFromPlace("Tokyo, Japan"), "JP");
  assert.equal(countryFromPlace("Brooklyn"), null);
});

import { viewerFor, displayPrice, parsePrice as parseMoney, ratesFromEcb, currencyForCountry } from "../src/lib/money.ts";

const R = { USD: 1, EUR: 1.08, GBP: 1.3, CAD: 0.7, JPY: 0.0062 };

test("viewer currency: picked cookie, then browser region, then dollars", () => {
  assert.equal(viewerFor("gbp", "en-US", R).currency, "GBP");
  assert.equal(viewerFor(null, "en-GB,en;q=0.9", R).currency, "GBP");
  assert.equal(viewerFor(null, "de", R).currency, "EUR");
  assert.equal(viewerFor(null, "fr-CA", R).currency, "CAD");
  assert.equal(viewerFor(null, "", R).currency, "USD");
  assert.equal(viewerFor("XYZ", "pt-BR", R).currency, "USD"); // no BRL rate in R
  assert.equal(viewerFor(null, "en-GB", R).locale, "en-GB");
});

test("price shows the viewer's currency with the seller's in parens", () => {
  const us = { currency: "USD", locale: "en-US" };
  const uk = { currency: "GBP", locale: "en-GB" };
  assert.deepEqual(displayPrice({ price: 455, priceAmount: 350, priceCurrency: "GBP" }, us, R), { main: "$455", asked: "£350" });
  assert.deepEqual(displayPrice({ price: 455, priceAmount: 350, priceCurrency: "GBP" }, uk, R), { main: "£350", asked: null });
  assert.deepEqual(displayPrice({ price: 1300, priceAmount: null, priceCurrency: null }, uk, R), { main: "£1,000", asked: "US$1,300" });
  assert.deepEqual(displayPrice({ price: 700, priceAmount: 1000, priceCurrency: "CAD" }, us, R), { main: "$700", asked: "CA$1,000" });
  assert.equal(displayPrice({ price: null }, us, R), null);
});

test("asking prices in many currencies", () => {
  assert.deepEqual(parseMoney("CA$1,200").currency, "CAD");
  assert.deepEqual(parseMoney("US$900").currency, "USD");
  assert.deepEqual(parseMoney("$900", "CAD").currency, "CAD");
  assert.deepEqual(parseMoney("$900", "EUR").currency, "USD");
  assert.equal(parseMoney("¥120,000").amount, 120000);
  assert.equal(parseMoney("CHF 2'400".replace("'", ",")).currency, "CHF");
  assert.equal(parseMoney("1.250,00 €").amount, 1250);
  assert.equal(currencyForCountry("FR", R), "EUR");
  assert.equal(currencyForCountry("SE", R), null);
});

test("ECB rates become dollars per unit", () => {
  const r = ratesFromEcb("<Cube currency='USD' rate='1.08'/><Cube currency='GBP' rate='0.8'/>");
  assert.equal(r.USD, 1);
  assert.ok(Math.abs(r.EUR - 1.08) < 1e-9);
  assert.ok(Math.abs(r.GBP - 1.35) < 1e-9);
});

import { looksLikeMeta } from "../src/lib/sourcing/voices.ts";

test("descriptions that narrate the brief are caught, real ones pass", () => {
  for (const bad of [
    "This is a featured find, so the long write-up applies: 150 to 250 words.",
    "Skeptic voice: open with doubts, then grudgingly admit it's great. Facts: title says first edition.",
    "Written as the time traveler: living in the era of the poster.",
    "I can't pin down an exact year from the facts given, so I'll write this as the sign.",
    "Draft check: the listing title says 1967.\n\nWriting now.",
    "Open with doubts: the haori is a short coat.",
  ]) assert.ok(looksLikeMeta(bad), bad);
  for (const ok of [
    "Here is a hand-coloured engraved map of Quebec, with a cartouche in the corner.",
    "Let's start with the doubts. The tan vinyl is scuffed at the corners.",
    "Fresh off the press, this poster carries the Simplon Orient Express to Aleppo.",
    "Somewhere between the track and the sky, a white sports prototype sits.",
  ]) assert.ok(!looksLikeMeta(ok), ok);
});

import { discoverWordThemes } from "../src/lib/children.ts";

test("word count: recurring unthemed Curiosities words become themes, junk and claimed words don't", () => {
  const cfg = { moveFrom: ["CURIOSITIES"], discover: { minItems: 3, minLength: 4, stopwords: ["antique", "silk", "black", "with", "minimum", "price", "open", "sale"] } };
  const items = [
    "Antique silk haori, black with camellias", "Antique silk haori, blue with maple", "Silk haori, ivory",
    "Hiroshige, Koume Embankment", "Hiroshige, Oji Inari Shrine", "Hiroshige II, Ochiai Bridge",
    "War shield (open sale, minimum price)", "Buffalo mask (open sale, minimum price)", "Comb (open sale, minimum price)",
    "Leica M3 camera", "Leica M2 camera", "Leica IIIf camera",
  ].map((title) => ({ category: "CURIOSITIES", title }));
  items.push({ category: "TOYS", title: "Haori doll" });
  const found = discoverWordThemes(items, [{ theme: "cameras", keywords: ["camera", "leica"] }], cfg);
  const names = found.map((f) => f.theme).sort();
  assert.ok(names.includes("haori") && names.includes("hiroshige"), names.join());
  assert.ok(!names.includes("leica") && !names.includes("minimum") && !names.includes("silk"));
});

import { itemPlace } from "../src/lib/country.ts";

test("item place: listing place or country, abroad relative to the viewer", () => {
  assert.deepEqual(itemPlace({ country: "JP", location: null }, "US"), { flag: "🇯🇵", short: "Japan", full: "Japan", abroad: true });
  assert.equal(itemPlace({ country: "US", location: null }, "US").short, "USA");
  assert.equal(itemPlace({ country: "US", location: null }, "US").abroad, false);
  assert.equal(itemPlace({ country: "US", location: null }, "GB").abroad, true);
  assert.equal(itemPlace({ country: "FR", location: "Paris" }, "US").full, "Paris, France");
  assert.equal(itemPlace({ country: "FR", location: "Paris, France" }, "US").full, "Paris, France");
  assert.equal(itemPlace({ country: null, location: null }, "US"), null);
  assert.equal(viewerFor(null, "en-GB", R).country, "GB");
  assert.equal(viewerFor(null, "", R).country, "US");
});

import { routeToThemed } from "../src/lib/children.ts";

test("routing: Curiosities by theme, a parent into its matching child", () => {
  const rules = [
    { theme: "clocks", keywords: ["clock"] },
    { theme: "japanese art", keywords: ["hiroshige"] },
    { theme: "rolex", keywords: ["rolex"] },
    { theme: "tudor", keywords: ["tudor submariner"] },
  ];
  const themed = [
    { key: "JAPANESE_ART", theme: "japanese art", parentKey: "ART" },
    { key: "WATCHES_ROLEX", theme: "rolex", parentKey: "WATCHES" },
    { key: "WATCHES_TUDOR", theme: "tudor", parentKey: "WATCHES" },
  ];
  assert.equal(routeToThemed("CURIOSITIES", { title: "Hiroshige, Oji Shrine" }, themed, rules), "JAPANESE_ART");
  assert.equal(routeToThemed("WATCHES", { title: "Rolex GMT-Master 1675" }, themed, rules), "WATCHES_ROLEX");
  assert.equal(routeToThemed("WATCHES", { title: "Rolex desk clock" }, themed, rules), "WATCHES_ROLEX"); // children only judge
  assert.equal(routeToThemed("WATCHES", { title: "Bulgari Octo" }, themed, rules), "WATCHES");
  assert.equal(routeToThemed("CURIOSITIES", { title: "Tudor Submariner 7928" }, themed, rules), "WATCHES_TUDOR");
  assert.equal(routeToThemed("CURIOSITIES", { title: "Tudor oak chest" }, themed, rules), "CURIOSITIES");
  assert.equal(routeToThemed("GUITARS", { title: "Rolex" }, themed, rules), "GUITARS");
});

import { modelOf } from "../src/lib/models.ts";

test("models: longest matching keyword within the maker wins", () => {
  const rules = [
    { categoryKey: "WATCHES_ROLEX", slug: "explorer", label: "Explorer", keywords: ["explorer"] },
    { categoryKey: "WATCHES_ROLEX", slug: "explorer-ii", label: "Explorer II", keywords: ["explorer ii"] },
    { categoryKey: "WATCHES_ROLEX", slug: "gmt-master", label: "GMT-Master", keywords: ["gmt-master"] },
    { categoryKey: "GUITARS_GIBSON", slug: "explorer-firebird", label: "Explorer", keywords: ["explorer"] },
  ];
  assert.equal(modelOf("WATCHES_ROLEX", "Rolex Explorer II 16570, polar dial", rules), "explorer-ii");
  assert.equal(modelOf("WATCHES_ROLEX", "Rolex Explorer 1016", rules), "explorer");
  assert.equal(modelOf("WATCHES_ROLEX", "1971 Rolex GMT-Master 1675", rules), "gmt-master");
  assert.equal(modelOf("GUITARS_GIBSON", "Gibson Explorer Korina", rules), "explorer-firebird");
  assert.equal(modelOf("WATCHES_OMEGA", "Omega Explorer", rules), null);
  assert.equal(modelOf("WATCHES_ROLEX", "Rolex Cellini", rules), null);
});

import { cleanSellerText, sellerTextFromPage } from "../src/lib/ingest/page-images.ts";

test("seller text: tags and shop policy lines stripped, thin text dropped", () => {
  const html =
    "<p>A rare 1960s Italian bar cabinet in walnut and parchment, designed by Guglielmo Ulrich for Arca Milano.</p>" +
    "<ul><li>Brass hardware, original</li><li>Interior mirrored &amp; lit</li></ul>" +
    "<p>Free shipping worldwide. Please contact us for a quote.</p><script>var x=1</script>";
  const t = cleanSellerText(html);
  assert.ok(t.includes("Guglielmo Ulrich") && t.includes("- Interior mirrored & lit"));
  assert.ok(!/shipping|contact us|var x/.test(t));
  assert.equal(cleanSellerText("<p>Lovely item.</p>"), null);
  const page =
    '<meta property="og:description" content="Short">' +
    '<script type="application/ld+json">{"@type":"Product","description":"' +
    "Original 1973 Polish film poster for Iluminacja, designed by Jan Lenica, printed offset on thin paper, folded as issued, with light wear at the folds and corners." +
    '"}</script>';
  assert.match(sellerTextFromPage(page), /Jan Lenica/);
});

import { stylesOf } from "../src/lib/styles.ts";

test("styles: a teak sideboard is Mid-Century and Scandinavian; Memphis is Postmodern", () => {
  assert.deepEqual(stylesOf("Mid-century Danish teak sideboard"), ["mid-century", "scandinavian"]);
  assert.deepEqual(stylesOf("Matteo Thun toothpick holder for Memphis, 1980s"), ["postmodern"]);
  assert.deepEqual(stylesOf("Oak farmhouse table"), []);
  assert.deepEqual(stylesOf("Lounge chair", "Designed by Børge Mogensen in Denmark"), ["scandinavian"]);
});

import { categoryPath, fitsUnder } from "../src/lib/categories.ts";

test("three levels: paths, depth guard, routing down and across trees", () => {
  const all = [
    { key: "MI", slug: "musical-instruments", parentKey: null },
    { key: "G", slug: "guitars", parentKey: "MI" },
    { key: "GIB", slug: "gibson", parentKey: "G" },
    { key: "MUSIC", slug: "records-audio", parentKey: null },
  ];
  assert.equal(categoryPath(all, "GIB"), "/categories/musical-instruments/guitars/gibson");
  assert.equal(fitsUnder(all, null, "G"), true);
  assert.equal(fitsUnder(all, null, "GIB"), false);
  assert.equal(fitsUnder(all, "G", "MUSIC"), true);
  assert.equal(fitsUnder(all, "MI", "MUSIC"), false);
  const themed = [
    { key: "G", theme: "guitars", parentKey: "MI" },
    { key: "AMP", theme: "amps", parentKey: "MI" },
    { key: "GIB", theme: "gibson", parentKey: "G" },
  ];
  const rules = [
    { theme: "amps", keywords: ["amp", "combo"] },
    { theme: "guitars", keywords: ["guitar", "gibson"] },
    { theme: "gibson", keywords: ["gibson"] },
  ];
  assert.equal(routeToThemed("MI", { title: "Gibson 1959 Les Paul guitar" }, themed, rules), "GIB");
  assert.equal(routeToThemed("MI", { title: "Gibson GA-20 combo" }, themed, rules), "AMP");
});

import { shopRulesFor } from "../src/lib/ingest/shop-checks.ts";

test("ffordes: the basket button means live; 404 and sold text still mean gone", () => {
  const url = "https://www.ffordes.com/p/SH-28-084275/rollei-twin-lens/t-black-metered";
  const rules = shopRulesFor("OTHER", url);
  const live = '<div class="productBuy"><a href="javascript:;" title="Add to basket" class="large btn add_to_basket">';
  assert.deepEqual(classifyShopPage(200, url, url, live, rules), { state: "live" });
  assert.equal(classifyShopPage(404, url, url, "<title>oops... sorry we couldn't find what you're looking for</title>", rules).state, "gone");
  assert.equal(classifyShopPage(200, url, url, "<p>no button here</p>", rules).state, "unknown");
  assert.deepEqual(shopRulesFor("OTHER", "https://example.com/x"), {});
  assert.deepEqual(shopRulesFor("POSTERPLUS", url), { shopify: true });
});

test("shop page: protocol-relative schema.org availability", () => {
  const url = "https://www.jimbodetools.com/products/stanley-45";
  const ld = (av) =>
    `<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","availability":"${av}"}}</script>`;
  assert.deepEqual(classifyShopPage(200, url, url, ld("//schema.org/InStock")), { state: "live" });
  assert.deepEqual(classifyShopPage(200, url, url, ld("//schema.org/OutOfStock")), { state: "gone", reason: "SOLD_OUT" });
  const micro = '<link itemprop="availability" href="//schema.org/SoldOut">';
  assert.deepEqual(classifyShopPage(200, url, url, micro), { state: "gone", reason: "SOLD_OUT" });
});

test("shop page: whitespace around a schema.org availability", () => {
  const url = "https://www.vinterior.co/furniture/chairs/x";
  const ld = (availability) =>
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", offers: { "@type": "Offer", availability } })}</script>`;
  assert.deepEqual(classifyShopPage(200, url, url, ld(" http://schema.org/InStock")), { state: "live" });
  assert.deepEqual(classifyShopPage(200, url, url, ld("\n  http://schema.org/OutOfStock ")), { state: "gone", reason: "SOLD_OUT" });
});

test("shop page: microdata availability in merchant-feed spelling", () => {
  const url = "https://relicsmusic.co.nz/products/x";
  const m = (v) => `<meta itemprop="availability" content="${v}">`;
  assert.deepEqual(classifyShopPage(200, url, url, m("in stock")), { state: "live" });
  assert.deepEqual(classifyShopPage(200, url, url, m("in_stock")), { state: "live" });
  assert.deepEqual(classifyShopPage(200, url, url, m("out of stock")), { state: "gone", reason: "SOLD_OUT" });
  assert.deepEqual(classifyShopPage(200, url, url, m("http://schema.org/InStock")), { state: "live" });
  assert.equal(classifyShopPage(200, url, url, m("maybe")).state, "unknown");
});

import { classifyShopifySecondOpinion, isShopifyPage, SHOPIFY_UNAVAILABLE } from "../src/lib/ingest/listing-status.ts";

test("shopify second opinion: only 'available: true' settles an unclear page", () => {
  assert.equal(isShopifyPage('<link href="//cdn.shopify.com/s/files/1/a.css">'), true);
  assert.equal(isShopifyPage('<script>Shopify.shop = "x.myshopify.com";</script>'), true);
  assert.equal(isShopifyPage("<p>We moved from Shopify to our own site</p>"), false);
  assert.deepEqual(classifyShopifySecondOpinion(200, { available: true }), { state: "live" });
  // Reported, never marked gone.
  assert.deepEqual(classifyShopifySecondOpinion(200, { available: false }), { state: "unknown", why: SHOPIFY_UNAVAILABLE });
  // The page itself loaded, so a missing or refused JSON changes nothing.
  for (const status of [404, 403, 429, 500]) assert.equal(classifyShopifySecondOpinion(status, null), null);
  assert.equal(classifyShopifySecondOpinion(200, {}), null);
});

import { shopifySecondOpinion } from "../src/lib/ingest/listing-status.ts";

test("shopify second opinion over an answer fetched as Chrome", () => {
  assert.deepEqual(shopifySecondOpinion({ state: "live" }), { state: "live" });
  assert.deepEqual(shopifySecondOpinion({ state: "gone", reason: "SOLD_OUT" }), { state: "unknown", why: SHOPIFY_UNAVAILABLE });
  // Still refused after the Chrome retry, or sent to another site: keep the page's verdict.
  assert.equal(shopifySecondOpinion({ state: "unknown", why: "HTTP 403", blocked: true }), null);
  assert.equal(shopifySecondOpinion({ state: "unknown", why: "redirected to example.com", blocked: true }), null);
  assert.equal(shopifySecondOpinion({ state: "gone", reason: "NOT_FOUND" }), null);
});

import { parseSearch, regionCountries, searchWords, toUsd, hasFilters } from "../src/lib/search.ts";

test("search: words, phrases and wildcards", () => {
  assert.deepEqual(searchWords('Gibson  "Les Paul" 1959 a 50%_off'), ["gibson", "les paul", "1959", "50off"]);
  assert.deepEqual(searchWords(""), []);
});

test("search: regions and price bounds", () => {
  assert.deepEqual(regionCountries("near", "gb"), ["GB"]);
  assert.ok(regionCountries("europe", "US").includes("GB"));
  assert.deepEqual(regionCountries("jp", "US"), ["JP"]);
  assert.equal(regionCountries("atlantis", "US"), null);
  const f = parseSearch({ q: "rolex", region: "asia", min: "5,000", max: "1000", sort: "bogus" }, "US");
  assert.equal(f.min, 1000);
  assert.equal(f.max, 5000);
  assert.equal(f.sort, "relevant");
  assert.equal(toUsd(100, 1.27), 127);
  assert.equal(toUsd(100, undefined), null);
  assert.equal(hasFilters(parseSearch({}, "US")), false);
  assert.equal(parseSearch({ region: "atlantis" }, "US").region, "");
});

import { categoryScope } from "../src/lib/search.ts";

test("search: picked categories take in their children", () => {
  const all = [
    { key: "MI", slug: "musical-instruments", parentKey: null },
    { key: "G", slug: "guitars", parentKey: "MI" },
    { key: "GIB", slug: "gibson", parentKey: "G" },
    { key: "W", slug: "watches", parentKey: null },
    { key: "P", slug: "posters", parentKey: null },
  ];
  const s = categoryScope(all, ["musical-instruments", "watches", "nope"]);
  assert.deepEqual(s.keys.sort(), ["G", "GIB", "MI", "W"]);
  assert.deepEqual(s.picked, ["musical-instruments", "watches"]);
  assert.equal(categoryScope(all, ["nope"]), null);
  assert.deepEqual(parseSearch({ cat: ["Watches", "watches", "posters"] }, "US").cats, ["watches", "posters"]);
});

import { placeFromListing, placeFromShopPage, placeFromUrl, geoKey, distanceKm } from "../src/lib/place.ts";
import { parseSearch as parseSearch2 } from "../src/lib/search.ts";

test("place: marketplace item pages", () => {
  const finn = '\\"location\\":{\\"position\\":{\\"lat\\":59.91,\\"lng\\":10.78,\\"links\\":{}},\\"postalCode\\":\\"0655\\",\\"postalName\\":\\"Oslo\\",\\"countryCode\\":\\"NO\\"}';
  assert.deepEqual(placeFromListing(finn, "https://www.finn.no/bap/forsale/ad.html?finnkode=1"), { location: "Oslo", postcode: "0655", country: "NO", lat: 59.91, lng: 10.78 });
  const ka = '<span id="viewad-locality" itemprop="addressLocality">\n   01309 Dresden - Striesen-West</span>';
  assert.equal(placeFromListing(ka, "https://www.kleinanzeigen.de/s-anzeige/x/1").location, "Dresden");
  const mp = '"location":{"isAbroad":false,"cityName":"Dordrecht","countryName":"Nederland","isOnCountryLevel":false,"countryAbbreviation":"NL"}';
  assert.deepEqual(placeFromListing(mp, "https://www.marktplaats.nl/v/a/m1").location, "Dordrecht");
  assert.equal(placeFromListing('"location":{"isAbroad":false,"isOnCountryLevel":true}', "https://www.2dehands.be/v/a/m1"), null);
  const ld = '<script type="application/ld+json">{"@type":"Product","offers":{"seller":{"address":{"addressLocality":"Macclesfield","addressRegion":"Cheshire","postalCode":"SK11","addressCountry":"GB"}}}}</script>';
  assert.equal(placeFromListing(ld, "https://www.sellingantiques.co.uk/1/x").location, "Macclesfield, Cheshire");
});

test("place: dealer pages by the shop's country", () => {
  const uk = "<footer>Pendulum, 51 Maddox St, London W1S 2PH. Tel 020</footer><p>Visit us: W1S 2PH</p>";
  assert.equal(placeFromShopPage(uk, "GB").postcode, "W1S 2PH");
  assert.equal(placeFromShopPage(uk, "NL"), null);
  const us = "<p>123 Main St<br>Orlando, FL 32828</p>";
  assert.deepEqual(placeFromShopPage(us, "US").postcode, "32828");
  const nl = "<p>Grotestraat 1, 5142 GB Waalwijk</p><p>© 2024 Morentz</p>";
  assert.equal(placeFromShopPage(nl, "NL").postcode, "5142 GB");
});

test("place: a link that says where the item is", () => {
  const at = (slug, h = "classiccars.com") => {
    const p = placeFromUrl(`https://${h}/listings/view/2131679/${slug}`);
    return p && [p.location, p.postcode, p.country];
  };
  assert.deepEqual(at("1967-chevrolet-camaro-for-sale-in-concord-north-carolina-28027"), ["Concord, NC", "28027", "US"]);
  assert.deepEqual(at("1953-mg-td-roadster-for-sale-in-poulsbo-wa-98370"), ["Poulsbo, WA", "98370", "US"]);
  assert.deepEqual(at("1967-chevrolet-camaro-for-sale-in-st-charles-missouri-63301", "www.classiccars.com"), ["St Charles, MO", "63301", "US"]);
  assert.deepEqual(at("x-for-sale-in-wheeling-west-virginia-26003"), ["Wheeling, WV", "26003", "US"]);
  assert.deepEqual(at("x-for-sale-in-new-york-new-york-10001"), ["New York, NY", "10001", "US"]);
  assert.equal(at("1967-chevrolet-camaro"), null);
  assert.equal(at("x-for-sale-in-concord-north-carolina-28027", "shop.example"), null);
});

test("place: geocode keys and distance", () => {
  assert.equal(geoKey({ country: "GB", postcode: "SK11 6AA", location: "Macclesfield" }), "gb|sk11 6aa|");
  assert.equal(geoKey({ country: null, postcode: null, location: " Oslo " }), "||oslo");
  const km = distanceKm({ lat: 51.5074, lng: -0.1278 }, { lat: 48.8566, lng: 2.3522 });
  assert.ok(km > 330 && km < 350);
  const f = parseSearch2({ near: "Leeds", within: "25", sort: "nearest" }, "GB");
  assert.deepEqual([f.near, f.within, f.unit, f.sort], ["Leeds", 25, "mi", "nearest"]);
  const g = parseSearch2({ within: "7", sort: "nearest" }, "DE");
  assert.deepEqual([g.within, g.unit, g.sort], [50, "km", "relevant"]);
});

test("place: years and prices aren't post codes", () => {
  assert.equal(placeFromShopPage("<p>Antique Swiss 1890 clock, Vissen Tekeningen 1880</p>", "NL"), null);
  assert.equal(placeFromShopPage("<p>Bredgade 12, 1260 København</p>", "DK").postcode, "1260");
  assert.equal(placeFromShopPage("<p>News 12, 2024 Next</p>", "BE"), null);
  assert.equal(placeFromShopPage("<p>Omega 3, 1970 Reference</p>", "AT"), null);
  assert.equal(placeFromShopPage("<p>News 12, 2024 Next</p><p>Kloosterstraat 15, 2000 Antwerpen</p>", "BE").postcode, "2000");
  assert.equal(placeFromShopPage("<p>Nieuws 14, 2021 December</p>", "NL"), null);
  assert.equal(placeFromShopPage("<p>Orologi 3 2026 The Casa</p>", "IT"), null);
  assert.equal(placeFromShopPage("<p>Nieuws 14 2021 December</p><p>Schiedamseweg 5, 3026AB Rotterdam</p>", "NL").postcode, "3026AB");
  assert.equal(placeFromShopPage("<p>Via Roma 3, 20121 Milano</p>", "IT").postcode, "20121");
});

test("place: the town without the street or page words around it", () => {
  const us = (t) => placeFromShopPage(`<p>${t} 12345</p>`, "US").location;
  for (const [text, town] of [
    ["12 Uintah Avenue Orlando, FL", "Orlando, FL"],
    ["1200 Dexter Ave N. Seattle, WA", "Seattle, WA"],
    ["136 Holt Avenue in Winter Park, FL", "Winter Park, FL"],
    ["9 Bainbridge St.Philadelphia, PA", "Philadelphia, PA"],
    ["115 DAVENPORT ST LE CLAIRE, IA", "LE CLAIRE, IA"],
    ["400 N 45th St Seattle, WA", "Seattle, WA"],
    ["400 S 7th Street Phoenix, AZ", "Phoenix, AZ"],
    ["30 N Prince St Suite C Lancaster, PA", "Lancaster, PA"],
    ["2 Victory Lane Elkhart Lake, WI", "Elkhart Lake, WI"],
    ["2200 Eustis St. St. Paul, MN", "St. Paul, MN"],
    ["5 Main Street St. Ignace, MI", "St. Ignace, MI"],
    ["10 Port St. Lucie, FL", "Port St. Lucie, FL"],
    ["10 East St. Louis, IL", "East St. Louis, IL"],
    ["10 St. Louis, MO", "St. Louis, MO"],
    ["10 Federal Way, WA", "Federal Way, WA"],
    ["10 Lane City, TX", "Lane City, TX"],
    ["10 Fond du Lac, WI", "Fond du Lac, WI"],
  ]) assert.equal(us(text), town);
  assert.equal(placeFromShopPage("<p>Hauptweg 5, 69117 Heidelberg Telefon 06221</p>", "DE").location, "Heidelberg");
  assert.equal(placeFromShopPage("<p>Kerkweg 5, 3994JA Houten The Netherlands</p>", "NL").location, "Houten");
  assert.equal(placeFromShopPage("<p>Kerkweg 5, 2587 VX Den Haag</p>", "NL").location, "Den Haag");
});

import { postcodeOf } from "../src/lib/place.ts";

test("place: typed post codes", () => {
  assert.deepEqual(postcodeOf("sk11 6aa", "GB"), { country: "gb", tries: ["SK11 6AA", "SK11"] });
  assert.deepEqual(postcodeOf("W1J", "GB"), { country: "gb", tries: ["W1J"] });
  assert.deepEqual(postcodeOf("94110", "US"), { country: "us", tries: ["94110"] });
  assert.deepEqual(postcodeOf("10115", "DE"), { country: "de", tries: ["10115"] });
  assert.equal(postcodeOf("Leeds", "GB"), null);
  assert.equal(postcodeOf("A1", "US"), null);
});

test("muted categories hide their whole branch, except where you're looking", () => {
  const all = [
    { key: "COMICS", slug: "comics", parentKey: null },
    { key: "MARVEL", slug: "marvel", parentKey: "COMICS" },
    { key: "XMEN", slug: "x-men", parentKey: "MARVEL" },
    { key: "WATCHES", slug: "watches", parentKey: null },
  ];
  assert.equal(mutedScope(all, []), null);
  assert.deepEqual(mutedScope(all, ["MARVEL"]), { keys: ["MARVEL", "XMEN"], slugs: ["marvel", "x-men"] });
  // On Comics, the muted Marvel branch stays hidden.
  assert.deepEqual(mutedScope(all, ["MARVEL"], "COMICS")?.keys, ["MARVEL", "XMEN"]);
  // On Marvel itself, or X-Men under it, nothing is hidden.
  assert.equal(mutedScope(all, ["MARVEL"], "MARVEL"), null);
  assert.equal(mutedScope(all, ["MARVEL"], "XMEN"), null);
  assert.equal(mutedScope(all, ["GONE"]), null);
});

test("saved units and distance fill in search's starting values", () => {
  assert.equal(parseSearch({}, "US").unit, "mi");
  assert.equal(parseSearch({}, "US", { unit: "km" }).unit, "km");
  assert.equal(parseSearch({}, "DE", { unit: null }).unit, "km");
  // The saved distance is the radius for a place that names none; a search with no place has no distance limit.
  assert.equal(parseSearch({}, "US", { within: 250 }).within, 0);
  assert.equal(parseSearch({ near: "oakland" }, "US", { within: 250 }).within, 250);
  assert.equal(parseSearch({ within: "10", near: "oakland" }, "US", { within: 250 }).within, 10);
  assert.equal(parseSearch({ near: "oakland" }, "US", { within: 7 }).within, 50);
});

import { priceBands } from "../src/lib/price-band.ts";

test("price arrows compare with the most specific group that has enough finds", () => {
  const parents = new Map([["ROLEX", "WATCHES"], ["WATCHES", null], ["POSTERS", null]]);
  const pts = (cat, model, prices) => prices.map((price, i) => ({ id: `${cat}-${model}-${i}`, category: cat, model, price }));
  const subs = pts("ROLEX", "sub", [9000, 9500, 10000, 10500, 11000, 6000, 16000]);
  const posters = pts("POSTERS", null, [100, 300, 900, 2700, 8100, 24000]);
  const few = pts("WATCHES", "rare", [1000, 50000]);
  const bands = priceBands([...subs, ...posters, ...few], parents);
  assert.equal(bands.get("ROLEX-sub-5")?.dir, "low");
  assert.equal(bands.get("ROLEX-sub-5")?.model, "sub");
  assert.equal(bands.get("ROLEX-sub-6")?.dir, "high");
  assert.equal(bands.get("ROLEX-sub-6")?.n, 6);
  assert.equal(bands.get("ROLEX-sub-2"), undefined);
  // Too spread out to say what typical is.
  assert.equal(bands.get("POSTERS-null-5"), undefined);
  // Only two in its model, so it is judged against all watches.
  assert.equal(bands.get("WATCHES-rare-0")?.categoryKey, "WATCHES");
  assert.equal(bands.get("WATCHES-rare-0")?.dir, "low");
});

import { liveFirst } from "../src/lib/availability.ts";

test("lists: every live find before every sold or expired one, order kept within each", () => {
  const past = new Date(Date.now() - 864e5);
  const f = (id, availability = "AVAILABLE", expiresAt = null) => ({ id, availability, expiresAt });
  const out = liveFirst([f("sold1", "SOLD"), f("a"), f("lapsed", "AVAILABLE", past), f("b"), f("exp", "EXPIRED"), f("c")]);
  assert.deepEqual(out.map((x) => x.id), ["a", "b", "c", "sold1", "lapsed", "exp"]);
});

import { guarded, keywordHit, matchesAny } from "../src/lib/keywords.ts";
import { withPosterRules } from "../src/lib/posters.ts";

test("keyword guards: not-phrases and confirming words", () => {
  const w = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9&:+-]+/g, " ").trim()} `;
  const records = ["lp", "vinyl", "45 rpm", "78 rpm", "record", "album"];
  assert.equal(matchesAny(w("1980 Guerciotti Super Record, 61cm"), records), false);
  assert.equal(matchesAny(w("Coin of Record proof florin"), records), false);
  assert.equal(matchesAny(w("Record No. 05 smoothing plane"), records), false);
  assert.equal(matchesAny(w("Blue Note record, 1958 mono pressing"), records), true);
  assert.equal(matchesAny(w("Miles Davis LP"), records), true);
  assert.equal(matchesAny(w("Brass life ring from a liner"), ["ring"]), false);
  assert.equal(matchesAny(w("18k gold signet ring"), ["ring"]), true);
  assert.equal(matchesAny(w("Heinke diving helmet"), ["helmet"]), false);
  assert.equal(matchesAny(w("WW2 M1 helmet with liner"), ["helmet"]), true);
  assert.equal(matchesAny(w("Pioneer Square street sign"), ["pioneer"]), false);
  assert.equal(matchesAny(w("Pioneer SX-1250 receiver"), ["pioneer"]), true);
  assert.equal(guarded(w("Aston Martin DB5 by Corgi")).includes(" aston "), false);
  assert.equal(keywordHit(w("vintage road map"), "road"), true); // the guard list blanks phrases; "road" itself left the bike theme
});

test("theme matching uses the guards: a Campagnolo Super Record bike is not a record", () => {
  const rules = [{ theme: "records", keywords: ["lp", "vinyl", "record", "album"] }, { theme: "bike", keywords: ["bike"] }];
  assert.equal(themeOfMusic({ title: "1982 Gios Super Record road bike, 62cm" }, rules), "bike");
  assert.equal(themeOfMusic({ title: "The Fall, Hit the North 12-inch record" }, rules), "records");
});

test("posters: a child's words send it to that child category, a placed poster stays put", () => {
  assert.equal(withPosterRules("CURIOSITIES", { title: "Fillmore concert poster, 1967" }).category, "POSTERS_ROCK");
  assert.equal(withPosterRules("POSTERS_ADVERTISING_AVIATION", { title: "Air France poster" }).category, "POSTERS_ADVERTISING_AVIATION");
  assert.equal(withPosterRules("CURIOSITIES", { title: "1955 Mille Miglia poster" }).category, "POSTERS_ADVERTISING_AUTOMOTIVE");
  assert.equal(withPosterRules("CURIOSITIES", { title: "Fly TWA poster, David Klein" }).category, "POSTERS_ADVERTISING_AVIATION");
  assert.equal(withPosterRules("CURIOSITIES", { title: "Scarborough LNER railway poster" }).category, "POSTERS_RAIL_TRAVEL");
  assert.equal(withPosterRules("CURIOSITIES", { title: "Cinzano advertising poster" }).category, "POSTERS_ADVERTISING");
  assert.deepEqual(withPosterRules("CURIOSITIES", { title: "Fillmore concert poster, 1967" }).subcategories, []);
  assert.equal(withPosterRules("WATCHES", { title: "Rolex Submariner 5513" }).category, "WATCHES");
});

test("feeds: a shop's default category and skipped titles", () => {
  const shop = { name: "Cycle Limited", host: "cyclelimited.com", currency: "USD", category: "SPORTS_CYCLING", skipTitle: "(?<!\\d)20(1[6-9]|2[0-6])(?!\\d)" };
  const p = { handle: "x", title: "Trek Domane SL 5 Road Bike - 2021, 52cm", variants: [{ price: "2400", available: true }], images: [{ src: "https://cdn/x.jpg" }] };
  assert.deepEqual(productToItem(p, shop, { USD: 1 }), { skip: "excluded" });
  const old = productToItem({ ...p, title: "1984 Colnago Super, Columbus SL" }, shop, { USD: 1 });
  assert.equal(old.item.category, "SPORTS_CYCLING");
});

import { isPlainDescription, plainDescription } from "../src/lib/sourcing/voices.ts";

test("descriptions: the Spotted on fallback is recognised, written ones are not", () => {
  assert.equal(isPlainDescription(plainDescription({ source: "eBay", location: "Leeds, UK", era: "1960s" })), true);
  assert.equal(isPlainDescription(plainDescription({ source: "Etsy" })), true);
  assert.equal(isPlainDescription("Spotted on a shelf in Leeds, this teak lamp hums."), false);
});

test("sneakers: secondary market only", async () => {
  const { isSneaker, sneakerVerdict } = await import("../src/lib/sneakers.ts");
  const { screen } = await import("../src/lib/sourcing/filters.ts");
  const v = (title, extra = {}) => sneakerVerdict({ title, ...extra }, 2026).ok;
  assert.equal(isSneaker("Air Jordan 1 Mid SE GS Game Royal, Youth 7Y"), true);
  assert.equal(isSneaker("1988 Nike Air Jordan 3 feat. Spike Lee Advertisement"), false);
  assert.equal(isSneaker("Ferry-Boat Dunkerque-Douvres SNCF"), false);
  assert.equal(isSneaker("Dunklings the Jewellers wristwatch catalogue"), false);
  assert.equal(v("1985 Nike Air Jordan 1 Chicago OG, size 10"), true);
  assert.equal(v("Nike Dunk Low Panda 2026 new release"), false);
  assert.equal(v("Air Jordan 4 Retro 2025 brand new in box"), false);
  assert.equal(v("Air Jordan 4 Retro 2025", { condition: "USED_GOOD" }), true);
  assert.equal(v("Air Jordan 11 Concord deadstock"), true);
  assert.equal(v("Yeezy 350 reps 1:1"), false);
  assert.equal(v("Nike Air Max 90 brand new in box"), false);
  assert.equal(v("Hermes Day Sneakers size 40", { url: "https://www.labellov.com/products/x" }), true);
  assert.equal(v("Converse Chuck Taylor All Star Hi, Made in USA"), true);
  const opts = { minPrice: 100, excludeWords: [], nowYear: 2026 };
  const ebay = (title, conditionId) => screen({ source: "EBAY", title, priceUsd: 300, imageUrl: "https://i.ebayimg.com/x.jpg", conditionId }, opts).ok;
  assert.equal(ebay("2015 Air Jordan 1 Retro High OG Bred", "1000"), true);
  assert.equal(ebay("Nike Dunk Low 2026 Panda", "1000"), false);
  assert.equal(ebay("Nike Air Max 1 sneakers", "3000"), true);
});

import { spellings, brandOf, withBrandKeywords } from "../src/lib/watch-brands.ts";
import { childSuggestions, latinPart } from "../src/lib/makers.ts";

test("watch brands: one maker however the title spells it", () => {
  assert.deepEqual(spellings("Jaeger LeCoultre").sort(), ["jaeger lecoultre", "jaeger-lecoultre", "jaegerlecoultre"]);
  for (const t of ["Jaeger-LeCoultre Memovox", "JAEGER LECOULTRE VOUGEMATIC", "Jaeger Le Coultre Etrier", "LeCoultre bumper automatic", "JaegerLeCoultre Reverso"])
    assert.equal(brandOf(t)?.label, "Jaeger-LeCoultre", t);
  assert.equal(brandOf("WWII AAF Type C-11 chronometric aircraft tachometer by Jaeger"), null);
  assert.equal(brandOf("Audemars-Piaget Royal Oak")?.label, "Audemars Piguet");
  assert.equal(brandOf("Piaget Polo 18k")?.label, "Piaget");
  assert.equal(brandOf("1987 TAG-Heuer Formula 1")?.label, "TAG Heuer");
  assert.equal(brandOf("Heuer Autavia 2446")?.label, "Heuer");
  assert.equal(brandOf("A.Lange & Söhne 1815")?.label, "A. Lange & Söhne");
  assert.equal(brandOf("VACHERON & CONSTANTIN Ref.4217")?.label, "Vacheron Constantin");
  assert.equal(brandOf("Universal Genève Polerouter")?.label, "Universal Genève");
  assert.equal(brandOf("Zenith Trans-Oceanic radio"), null); // a bare Zenith counts only inside Wristwatches
  assert.equal(brandOf("Zenith Sporto cal. 126", true)?.label, "Zenith");
  const [r] = withBrandKeywords([{ theme: "jaeger lecoultre", keywords: ["jaeger lecoultre"] }]);
  assert.ok(r.keywords.includes("jaeger-lecoultre") && r.keywords.includes("le coultre"));
});

test("routing: looser spellings count inside the parent only", () => {
  const rules = withBrandKeywords([
    { theme: "rolex", keywords: ["rolex"] },
    { theme: "tudor", keywords: ["tudor submariner"] },
    { theme: "rolex daytona", keywords: ["rolex daytona"] },
    { theme: "vacheron constantin", keywords: ["vacheron constantin"] },
  ]);
  const themed = [
    { key: "WATCHES_ROLEX", theme: "rolex", parentKey: "WATCHES" },
    { key: "WATCHES_TUDOR", theme: "tudor", parentKey: "WATCHES" },
    { key: "WATCHES_VC", theme: "vacheron constantin", parentKey: "WATCHES" },
    { key: "ROLEX_DAYTONA", theme: "rolex daytona", parentKey: "WATCHES_ROLEX" },
  ];
  assert.equal(routeToThemed("WATCHES", { title: "TUDOR MINI-SUB Ref.73091" }, themed, rules), "WATCHES_TUDOR");
  assert.equal(routeToThemed("CURIOSITIES", { title: "Tudor oak chest" }, themed, rules), "CURIOSITIES");
  assert.equal(routeToThemed("WATCHES", { title: "1990 Rolex Zenith Daytona ref. 16523" }, themed, rules), "ROLEX_DAYTONA");
  assert.equal(routeToThemed("CURIOSITIES", { title: "Daytona 500 program 1967" }, themed, rules), "CURIOSITIES");
  assert.equal(routeToThemed("WATCHES", { title: "VACHERON & CONSTANTIN Ref.6067" }, themed, rules), "WATCHES_VC");
});

test("slugs fold accents", () => {
  assert.equal(slugOf("Universal Genève"), "universal-geneve");
  assert.equal(keyOf("Omega Genève"), "OMEGA_GENEVE");
  assert.equal(slugOf("Børge Mogensen"), "borge-mogensen");
  assert.equal(slugOf("Rock & Roll"), "rock-roll");
});

test("maker suggestions: official watch names, Latin labels", () => {
  assert.equal(latinPart("ロント(RONT"), "RONT");
  assert.equal(latinPart("STURMANSKIE(シュトゥルマンスキー"), "STURMANSKIE");
  const cats = [
    { key: "WATCHES_CLOCKS", parentKey: null, label: "Watches & Clocks", theme: null },
    { key: "WATCHES", parentKey: "WATCHES_CLOCKS", label: "Wristwatches", theme: null },
    { key: "AUTOMOTIVE_AUTOMOBILIA", parentKey: null, label: "Automobilia", theme: null },
  ];
  const cfg = { minItems: 3, minParent: 1, examples: 2, skipCategories: [], stopwords: ["vintage"], givenNames: [] };
  const items = [
    ...["A. Lange & Söhne 1815", "A.Lange & Söhne Lange 1", "A. Lange & Söhne Saxonia", "Jaeger-LeCoultre Memovox", "Jaeger LeCoultre Tank", "JAEGER LECOULTRE Vougematic", "Jaeger-LeCoultre Reverso"].map((title) => ({ category: "WATCHES", title })),
    ...["1981 Patek Philippe Nautilus Advertisement", "1958 Patek Philippe Ref. 2526 Advertisement", "Patek Philippe Aquanaut Advertisement"].map((title) => ({ category: "AUTOMOTIVE_AUTOMOBILIA", title })),
  ];
  const got = childSuggestions(items, cats, new Map(), cfg).map((c) => `${c.parentKey}/${c.name}=${c.label}:${c.count}`).sort();
  assert.deepEqual(got, ["WATCHES/a lange & sohne=A. Lange & Söhne:3", "WATCHES/jaeger lecoultre=Jaeger-LeCoultre:4"]);
});

test("sneakers: secondary market only", async () => {
  const { isSneaker, sneakerVerdict } = await import("../src/lib/sneakers.ts");
  const { screen } = await import("../src/lib/sourcing/filters.ts");
  const v = (title, extra = {}) => sneakerVerdict({ title, ...extra }, 2026).ok;
  assert.equal(isSneaker("Air Jordan 1 Mid SE GS Game Royal, Youth 7Y"), true);
  assert.equal(isSneaker("1988 Nike Air Jordan 3 feat. Spike Lee Advertisement"), false);
  assert.equal(isSneaker("Ferry-Boat Dunkerque-Douvres SNCF"), false);
  assert.equal(isSneaker("Dunklings the Jewellers wristwatch catalogue"), false);
  assert.equal(v("1985 Nike Air Jordan 1 Chicago OG, size 10"), true);
  assert.equal(v("Nike Dunk Low Panda 2026 new release"), false);
  assert.equal(v("Air Jordan 4 Retro 2025 brand new in box"), false);
  assert.equal(v("Air Jordan 4 Retro 2025", { condition: "USED_GOOD" }), true);
  assert.equal(v("Air Jordan 11 Concord deadstock"), true);
  assert.equal(v("Yeezy 350 reps 1:1"), false);
  assert.equal(v("Nike Air Max 90 brand new in box"), false);
  assert.equal(v("Hermes Day Sneakers size 40", { url: "https://www.labellov.com/products/x" }), true);
  assert.equal(v("Converse Chuck Taylor All Star Hi, Made in USA"), true);
  const opts = { minPrice: 100, excludeWords: [], nowYear: 2026 };
  const ebay = (title, conditionId) => screen({ source: "EBAY", title, priceUsd: 300, imageUrl: "https://i.ebayimg.com/x.jpg", conditionId }, opts).ok;
  assert.equal(ebay("2015 Air Jordan 1 Retro High OG Bred", "1000"), true);
  assert.equal(ebay("Nike Dunk Low 2026 Panda", "1000"), false);
  assert.equal(ebay("Nike Air Max 1 sneakers", "3000"), true);
});

test("sweep: a blocking shop is asked three times and doesn't use up the cap", async () => {
  const { runSweep } = await import("../src/lib/ingest/sweep.ts");
  const at = (host, n) => Array.from({ length: n }, (_, i) => ({ id: `${host}-${i}`, title: "x", url: `https://www.${host}/p/${i}`, sourceSite: "OTHER" }));
  let clock = 1_000_000;
  const asked = [];
  const r = await runSweep([...at("blocks.example", 20), ...at("a.example", 6), ...at("b.example", 6)], {
    max: 10,
    gapMs: () => 1500,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    check: async (f) => {
      const host = new URL(f.url).hostname;
      asked.push([host, clock]);
      clock += 100;
      return host.includes("blocks") ? { outcome: "unknown", blocked: true, note: "HTTP 429" } : { outcome: "live" };
    },
    reportNotes: [],
  });
  assert.equal(r.due, 32);
  assert.equal(r.checked, 10);
  assert.deepEqual(r.stopped, ["blocks.example"]);
  assert.deepEqual(r.leftUnchecked, { "blocks.example": 17 });
  assert.deepEqual(r.byHost["blocks.example"].refusals, { "HTTP 429": 3 });
  assert.equal(r.bySource.OTHER.live, 7);
  const last = {};
  for (const [host, t] of asked) {
    if (last[host]) assert.ok(t - last[host] >= 1500, `${host} asked again after ${t - last[host]}ms`);
    last[host] = t;
  }
});

test("sweep: everything due is checked when under the cap, vanished finds don't count", async () => {
  const { runSweep } = await import("../src/lib/ingest/sweep.ts");
  const due = ["1", "2", "3"].map((id) => ({ id, title: "t", url: `https://s${id}.example/x`, sourceSite: "OTHER" }));
  const r = await runSweep(due, {
    max: 500,
    gapMs: () => 0,
    check: async (f) => (f.id === "2" ? null : f.id === "3" ? { outcome: "gone", note: "SOLD_OUT" } : { outcome: "unknown", note: "odd" }),
    reportNotes: ["odd"],
  });
  assert.equal(r.checked, 2);
  assert.deepEqual(r.notes, ['OTHER 1 "t": odd https://s1.example/x', 'OTHER 3 "t": SOLD_OUT https://s3.example/x']);
  assert.deepEqual(r.stopped, []);
});

test("sweep: finds whose source has no API keys are counted, not checked", async () => {
  const { runSweep } = await import("../src/lib/ingest/sweep.ts");
  const find = (id, sourceSite) => ({ id, title: "t", url: `https://${sourceSite.toLowerCase()}.example/${id}`, sourceSite });
  const due = [find("1", "EBAY"), find("2", "EBAY"), find("3", "OTHER"), find("4", "ETSY"), find("5", "OTHER")];
  const run = async (noKeys) => {
    const asked = [];
    const r = await runSweep(due, {
      max: 2,
      noKeys,
      gapMs: () => 0,
      check: async (f) => (asked.push(f.id), { outcome: "live" }),
      reportNotes: [],
    });
    return { r, asked };
  };
  const without = await run(["EBAY", "ETSY"]);
  assert.deepEqual(without.asked, ["3", "5"]);
  assert.equal(without.r.due, 2);
  assert.deepEqual(without.r.noKeys, { EBAY: 2, ETSY: 1 });
  const withKeys = await run([]);
  assert.deepEqual(withKeys.asked, ["1", "2"]);
  assert.deepEqual(withKeys.r.noKeys, {});
});

test("doubled find URLs: the inner URL on the same shop is the real one", async () => {
  const { unwrapDoubledUrl } = await import("../src/lib/ingest/find-url.ts");
  assert.equal(
    unwrapDoubledUrl("https://thevintagetoolshoppe.com/products/https://thevintagetoolshoppe.com/product/stanley-no-80m-malleable-iron-cabinet-scraper-usa-26091602/"),
    "https://thevintagetoolshoppe.com/product/stanley-no-80m-malleable-iron-cabinet-scraper-usa-26091602/",
  );
  assert.equal(
    unwrapDoubledUrl("https://www.tooltique.co.uk/products/https://www.tooltique.co.uk/shop/vintage-6-pair-brass-trammel-points-refurbished-ready-to-use/"),
    "https://www.tooltique.co.uk/shop/vintage-6-pair-brass-trammel-points-refurbished-ready-to-use/",
  );
  assert.equal(
    unwrapDoubledUrl("https://thevintagetoolshoppe.com/products/https%3A%2F%2Fthevintagetoolshoppe.com%2Fproduct%2Fx%2F"),
    "https://thevintagetoolshoppe.com/product/x/",
  );
  assert.equal(
    unwrapDoubledUrl("https://thevintagetoolshoppe.com/products/https://thevintagetoolshoppe.com/product/stanley-no-100%c2%bd-squirrel-tail/"),
    "https://thevintagetoolshoppe.com/product/stanley-no-100%c2%bd-squirrel-tail/",
  );
  const plain = "https://shop.example/products/plain-handle";
  assert.equal(unwrapDoubledUrl(plain), plain);
  const other = "https://shop.example/out/https://elsewhere.example/item/1";
  assert.equal(unwrapDoubledUrl(other), other);
  const query = "https://shop.example/redirect?to=https://shop.example/item/1";
  assert.equal(unwrapDoubledUrl(query), query);
});
