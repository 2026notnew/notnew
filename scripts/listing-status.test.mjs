// Checks the listing classifiers on saved pages. No network, no database.
//   npm run test:listings      (Node 22.18+ runs the .ts module directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyCraigslistPage,
  classifyEbayItem,
  classifyEtsyListing,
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
