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
