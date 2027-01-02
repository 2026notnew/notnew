// Which photo answers count as "the shop took it down". No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeadPhotoStatus } from "../src/lib/ingest/dead-photo.ts";

test("only 404 and 410 are dead photos", () => {
  assert.equal(isDeadPhotoStatus(404), true);
  assert.equal(isDeadPhotoStatus(410), true);
  for (const s of [200, 301, 400, 401, 403, 429, 500, 502, 503]) assert.equal(isDeadPhotoStatus(s), false, String(s));
});
