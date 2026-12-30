import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/QueueBulkList.tsx", import.meta.url), "utf8");

test("moderation list thumbnails are 72px, lazy, and reserve their space", () => {
  const img = src.match(/<(?:img|SafeImg) src=\{r\.imageUrl\}[^>]*>/)?.[0] ?? "";
  assert.match(img, /width=\{72\}/);
  assert.match(img, /height=\{72\}/);
  assert.match(img, /loading="lazy"/);
  assert.match(img, /h-\[4\.5rem\] w-\[4\.5rem\]/);
});

test("the thumbnail grid column matches the image size", () => {
  assert.match(src, /grid-cols-\[1\.25rem_4\.5rem_/);
});
