import test from "node:test";
import assert from "node:assert/strict";
import { queueWhere, parseQueueFilter } from "../src/lib/queue-filter.ts";
import { probeImageSizeTwice } from "../src/lib/image-size.ts";

const tree = [{ key: "A", parentKey: null }];

test("the daily queue never lists held items, whatever the filter", () => {
  assert.equal(queueWhere({}, tree).ruleId, null);
  assert.equal(queueWhere(parseQueueFilter({ source: "EBAY", rule: "held" }), tree).ruleId, null);
  assert.equal(queueWhere(parseQueueFilter({ rule: "P3" }), tree).ruleId, null);
  assert.equal(queueWhere({ origin: "automated", min: 100 }, tree).status, "QUEUED");
});

test("a failed photo check is asked again once; one good answer is enough", async () => {
  const size = { width: 800, height: 600, type: "jpeg" };
  let calls = 0;
  const flaky = async () => (++calls === 1 ? null : size);
  assert.deepEqual(await probeImageSizeTwice("u", { userAgent: "x", pauseMs: 1 }, flaky), size);
  assert.equal(calls, 2);
  calls = 0;
  const good = async () => (calls++, size);
  assert.deepEqual(await probeImageSizeTwice("u", { userAgent: "x", pauseMs: 1 }, good), size);
  assert.equal(calls, 1);
  calls = 0;
  const dead = async () => (calls++, null);
  assert.equal(await probeImageSizeTwice("u", { userAgent: "x", pauseMs: 1 }, dead), null);
  assert.equal(calls, 2); // twice, then it is flagged
});
