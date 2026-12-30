import test from "node:test";
import assert from "node:assert/strict";
import { memberListingsEnabled, publicKinds, linked, isListing } from "../src/lib/member-listings.ts";
import { isCheckable } from "../src/lib/ingest/check.ts";
import { SOURCE_LABELS, FIND_SOURCE_OPTIONS } from "../src/lib/categories.ts";

const withFlag = (v, fn) => {
  const was = process.env.MEMBER_LISTINGS_ENABLED;
  if (v === undefined) delete process.env.MEMBER_LISTINGS_ENABLED;
  else process.env.MEMBER_LISTINGS_ENABLED = v;
  try {
    return fn();
  } finally {
    if (was === undefined) delete process.env.MEMBER_LISTINGS_ENABLED;
    else process.env.MEMBER_LISTINGS_ENABLED = was;
  }
};

test("the feature is off unless MEMBER_LISTINGS_ENABLED is 1", () => {
  assert.equal(withFlag(undefined, memberListingsEnabled), false);
  assert.equal(withFlag("0", memberListingsEnabled), false);
  assert.equal(withFlag("true", memberListingsEnabled), false);
  assert.equal(withFlag("1", memberListingsEnabled), true);
});

test("public queries hide listings while the feature is off, and staff see them", () => {
  assert.deepEqual(withFlag(undefined, () => publicKinds()), { kind: "FIND" });
  assert.deepEqual(withFlag(undefined, () => publicKinds(true)), {});
  assert.deepEqual(withFlag("1", () => publicKinds()), {});
});

test("linked() keeps only rows with an outside link", () => {
  const rows = [{ id: "a", url: "https://x.test/1" }, { id: "b", url: null }];
  assert.deepEqual(linked(rows).map((r) => r.id), ["a"]);
});

test("isListing", () => {
  assert.equal(isListing({ kind: "LISTING" }), true);
  assert.equal(isListing({ kind: "FIND" }), false);
});

test("a member listing is never checked against a source site", () => {
  assert.equal(isCheckable({ sourceSite: "MEMBER", url: null, externalId: null }), false);
  assert.equal(isCheckable({ sourceSite: "OTHER", url: null, externalId: null }), false);
  assert.equal(isCheckable({ sourceSite: "OTHER", url: "https://shop.test/p/1", externalId: null }), true);
});

test("MEMBER has a label but is not a source a find can name", () => {
  assert.equal(SOURCE_LABELS.MEMBER, "Listed by a member");
  assert.ok(!FIND_SOURCE_OPTIONS.some(([v]) => v === "MEMBER"));
});

import { validateListing, usernameLooksLikeEmail, MAX_LISTING_PHOTOS } from "../src/lib/listing-form.ts";
import { createUploadUrl } from "../src/lib/s3.ts";

const ok = {
  title: "1962 Gibson ES-335",
  description: "Original case, new strings, one small chip on the back.",
  category: "MUSIC",
  priceRaw: "450",
  condition: "USED_GOOD",
  location: "Portland, OR",
  delivery: "BOTH",
  bestOffer: true,
  owns: true,
  images: ["https://cdn.test/finds/a.jpg", "https://cdn.test/finds/b.jpg"],
};

test("a complete listing passes, with no price minimum", () => {
  const r = validateListing(ok);
  assert.ok(r.value);
  assert.equal(r.value.priceAmount, 450);
  assert.ok(validateListing({ ...ok, priceRaw: "12.50" }).value);
  assert.deepEqual(r.value.images, ok.images);
});

test("each required piece is checked", () => {
  const bad = (patch) => validateListing({ ...ok, ...patch }).error;
  assert.ok(bad({ title: "ab" }));
  assert.ok(bad({ description: "short" }));
  assert.ok(bad({ category: "" }));
  assert.ok(bad({ priceRaw: "" }));
  assert.ok(bad({ priceRaw: "0" }));
  assert.ok(bad({ priceRaw: "abc" }));
  assert.ok(bad({ condition: "UNKNOWN" }));
  assert.ok(bad({ condition: "" }));
  assert.ok(bad({ location: "" }));
  assert.ok(bad({ delivery: "" }));
  assert.ok(bad({ owns: false }));
  assert.ok(bad({ images: [] }));
  assert.ok(bad({ images: Array.from({ length: MAX_LISTING_PHOTOS + 1 }, (_, i) => `https://cdn.test/finds/${i}.jpg`) }));
});

test("a street address is refused as a location, a town is fine", () => {
  assert.match(validateListing({ ...ok, location: "123 Main St, Portland" }).error, /town and region/);
  assert.match(validateListing({ ...ok, location: "Apt 4, Portland" }).error, /town and region/);
  assert.ok(validateListing({ ...ok, location: "St. Louis, MO" }).value);
  assert.ok(validateListing({ ...ok, location: "Macclesfield, Cheshire" }).value);
});

test("duplicate photos collapse and order is kept", () => {
  const r = validateListing({ ...ok, images: ["https://cdn.test/finds/b.jpg", "https://cdn.test/finds/a.jpg", "https://cdn.test/finds/b.jpg"] });
  assert.deepEqual(r.value.images, ["https://cdn.test/finds/b.jpg", "https://cdn.test/finds/a.jpg"]);
});

test("a username that is just the start of the email address is caught", () => {
  assert.equal(usernameLooksLikeEmail("chrismenke", "chrismenke@mac.com"), true);
  assert.equal(usernameLooksLikeEmail("chrismenke4821", "chrismenke@mac.com"), true);
  assert.equal(usernameLooksLikeEmail("Chris_M", "chrismenke@mac.com"), false);
});

test("a signed photo upload is capped at 10 MB", async () => {
  process.env.AWS_ACCESS_KEY_ID = "x";
  process.env.AWS_SECRET_ACCESS_KEY = "y";
  await assert.rejects(() => createUploadUrl("image/jpeg", 10_000_001), /too large/);
  await assert.rejects(() => createUploadUrl("image/jpeg", 0), /too large/);
  await assert.rejects(() => createUploadUrl("application/pdf", 100), /Unsupported/);
  const r = await createUploadUrl("image/jpeg", 123456);
  assert.match(r.uploadUrl, /content-length/i);
});
