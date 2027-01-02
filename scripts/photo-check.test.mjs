// The nightly photo check's rules: how a fetch is judged and when a find is unpublished.
//   npm run test:photo-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { judge, findVerdict, nextState, looksLikeImage } from "../src/lib/photo-check.ts";

const jpeg = new Uint8Array(2000).fill(1);
jpeg[0] = 0xff; jpeg[1] = 0xd8;
const html = new TextEncoder().encode("<!DOCTYPE html><html><body>Not found</body></html>");
const json = new TextEncoder().encode("{}");

test("a real JPEG loads, whatever its content-type says", () => {
  assert.equal(judge({ status: 206, contentType: "binary/octet-stream", bytes: jpeg, totalBytes: 50000 }), "ok");
});
test("a 404 page, an HTML body or {} is a failure", () => {
  assert.equal(judge({ status: 404, contentType: "text/html", bytes: html, totalBytes: 2770 }), "fail");
  assert.equal(judge({ status: 200, contentType: "text/html", bytes: html, totalBytes: 2770 }), "fail");
  assert.equal(judge({ status: 200, contentType: "application/json", bytes: json, totalBytes: 2 }), "fail");
});
test("a 403 or 401 is blocked, not failed: the shop refuses servers, visitors' browsers still load it", () => {
  for (const status of [401, 403]) assert.equal(judge({ status, contentType: null, bytes: null, totalBytes: null }), "blocked");
  assert.equal(findVerdict(["blocked", "blocked"]), "blocked");
  assert.equal(findVerdict(["blocked", "fail"]), "blocked");
  assert.equal(findVerdict(["blocked", "ok"]), "ok");
  assert.equal(nextState({ fails: 1, doubts: 0, lastNight: "2027-01-01", lastStatus: "404", firstSeen: "2027-01-01" }, "blocked", "2027-01-02", "403").action, "none");
});
test("a 1x1 placeholder is a failure", () => {
  const gif = new TextEncoder().encode("GIF89a\x01\x00\x01\x00");
  assert.equal(judge({ status: 200, contentType: "image/gif", bytes: gif, totalBytes: 43 }), "fail");
});
test("timeouts, resets, 429 and 5xx are inconclusive", () => {
  for (const status of [null, 429, 500, 503]) {
    assert.equal(judge({ status, contentType: null, bytes: null, totalBytes: null }), "inconclusive");
  }
});
test("a find is bad only when none of its photos loads", () => {
  assert.equal(findVerdict(["fail", "ok"]), "ok");
  assert.equal(findVerdict(["fail", "inconclusive"]), "inconclusive");
  assert.equal(findVerdict(["fail", "fail"]), "fail");
});
test("svg counts as an image", () => {
  assert.ok(looksLikeImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')));
});

test("two failing nights in a row unpublish; a good night resets", () => {
  let s = nextState(null, "fail", "2026-12-31", "404");
  assert.equal(s.action, "watch");
  s = nextState(s.state, "fail", "2026-12-31", "404"); // rerun the same night
  assert.equal(s.action, "watch");
  s = nextState(s.state, "fail", "2026-01-01", "404");
  assert.equal(s.action, "unpublish");
  const reset = nextState(s.state, "ok", "2026-01-02", "");
  assert.equal(reset.state, null);
});
test("a doubtful night waits; three in a row count as one failure", () => {
  let s = nextState(null, "inconclusive", "n1", "timeout");
  s = nextState(s.state, "inconclusive", "n2", "timeout");
  assert.equal(s.state.fails, 0);
  s = nextState(s.state, "inconclusive", "n3", "timeout");
  assert.equal(s.state.fails, 1);
  assert.equal(s.action, "watch");
});
test("a doubtful night does not reset a failure", () => {
  let s = nextState(null, "fail", "n1", "404");
  s = nextState(s.state, "inconclusive", "n2", "timeout");
  assert.equal(s.state.fails, 1);
  assert.equal(s.action, "watch");
});
