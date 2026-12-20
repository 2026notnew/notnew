import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFeedback, FEEDBACK_MAX } from "@/lib/feedback";

test("keeps a normal suggestion and its page", () => {
  assert.deepEqual(cleanFeedback({ body: "  Add a watches filter\r\n", page: "/categories/watches" }), {
    body: "Add a watches filter",
    page: "/categories/watches",
  });
});

test("honeypot filled means drop silently", () => {
  assert.equal(cleanFeedback({ body: "buy pills now", page: "/", website: "http://spam" }), null);
});

test("too short and too long are errors", () => {
  assert.ok("error" in cleanFeedback({ body: "hi", page: "/" }));
  assert.ok("error" in cleanFeedback({ body: "x".repeat(FEEDBACK_MAX + 1), page: "/" }));
});

test("page must be a site path", () => {
  for (const page of ["https://evil.example/", "javascript:alert(1)", "/ok path", ""]) {
    assert.equal(cleanFeedback({ body: "fine suggestion", page }).page, null, page);
  }
});
