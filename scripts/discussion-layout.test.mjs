import test from "node:test";
import assert from "node:assert/strict";
import { layoutDiscussion, stripCount, wantedFinds } from "../src/lib/discussion-layout.ts";

const nums = (n, p = "") => Array.from({ length: n }, (_, i) => `${p}${i}`);
const shape = (b) => b.map((x) => `${x.kind[0]}${x.items.length}`).join(" ");

test("no comments: just the closing six", () => {
  assert.equal(shape(layoutDiscussion([], nums(6, "f"))), "f6");
});

test("under 10 comments: comments, then the closing six", () => {
  assert.equal(shape(layoutDiscussion(nums(7), nums(6, "f"))), "c7 f6");
  assert.equal(stripCount(10), 0);
  assert.equal(shape(layoutDiscussion(nums(10), nums(6, "f"))), "c10 f6");
});

test("10 comments, 3 like this, 10 comments, 3, then 6", () => {
  assert.equal(shape(layoutDiscussion(nums(30), nums(12, "f"))), "c10 s3 c10 s3 c10 f6");
  assert.equal(shape(layoutDiscussion(nums(25), nums(12, "f"))), "c10 s3 c10 s3 c5 f6");
  assert.equal(shape(layoutDiscussion(nums(11), nums(9, "f"))), "c10 s3 c1 f6");
});

test("no find repeats across strips and the closing row", () => {
  const ids = layoutDiscussion(nums(40), nums(30, "f")).filter((b) => b.kind !== "comments").flatMap((b) => b.items);
  assert.equal(new Set(ids).size, ids.length);
  // the closest matches close the page
  assert.deepEqual(layoutDiscussion(nums(15), nums(9, "f")).at(-1).items, nums(6, "f"));
});

test("short supply: no stub strips, fewer than 6 still shown", () => {
  assert.equal(shape(layoutDiscussion(nums(30), nums(8, "f"))), "c10 c10 c10 f6");
  assert.equal(shape(layoutDiscussion(nums(15), nums(4, "f"))), "c10 c5 f4");
  assert.equal(shape(layoutDiscussion(nums(15), [])), "c10 c5");
});

test("how many to fetch, and the cap on very long threads", () => {
  assert.equal(wantedFinds(0), 6);
  assert.equal(wantedFinds(10), 6);
  assert.equal(wantedFinds(11), 9);
  assert.equal(wantedFinds(30), 12);
  assert.equal(stripCount(1000), 6);
});
