import { test } from "node:test";
import assert from "node:assert/strict";
import { digestScope, isDue } from "../src/lib/alerts/digest.ts";
import { renderHtml, renderText, subjectFor } from "../src/lib/alerts/render.ts";

const tree = [
  { key: "WATCHES", slug: "watches", label: "Watches", parentKey: null },
  { key: "WATCHES_ROLEX", slug: "rolex", label: "Rolex", parentKey: "WATCHES" },
  { key: "WATCHES_ROLEX_SUB", slug: "submariner", label: "Submariner", parentKey: "WATCHES_ROLEX" },
  { key: "WATCHES_SEIKO", slug: "seiko", label: "Seiko", parentKey: "WATCHES" },
  { key: "POSTERS", slug: "posters", label: "Posters", parentKey: null },
];

test("digest scope: a favorite and everything under it, less what's muted", () => {
  assert.deepEqual(digestScope(tree, ["WATCHES"], []).sort(), ["WATCHES", "WATCHES_ROLEX", "WATCHES_ROLEX_SUB", "WATCHES_SEIKO"]);
  assert.deepEqual(digestScope(tree, ["WATCHES"], ["WATCHES_ROLEX"]).sort(), ["WATCHES", "WATCHES_SEIKO"]);
  assert.deepEqual(digestScope(tree, ["GONE", "POSTERS"], []), ["POSTERS"]);
  assert.deepEqual(digestScope(tree, [], []), []);
});

test("digest due: daily after 20 hours, weekly on Sundays after six days, never when off", () => {
  const sun = new Date("2026-12-27T03:00:00Z"); // Saturday 7 PM in Los Angeles
  const sunPT = new Date("2026-12-28T03:00:00Z"); // Sunday 7 PM in Los Angeles
  assert.equal(isDue("OFF", null, sunPT), false);
  assert.equal(isDue("DAILY", null, sun), true);
  assert.equal(isDue("DAILY", new Date(sun.getTime() - 19 * 3_600_000), sun), false);
  assert.equal(isDue("DAILY", new Date(sun.getTime() - 23 * 3_600_000), sun), true);
  assert.equal(isDue("WEEKLY", null, sun), false);
  assert.equal(isDue("WEEKLY", null, sunPT), true);
  assert.equal(isDue("WEEKLY", new Date(sunPT.getTime() - 3 * 86_400_000), sunPT), false);
});

test("digest email: subject, escaping, unsubscribe and more links", () => {
  const sections = [{
    kind: "NEW",
    title: "New in your categories",
    items: [{ id: "a", title: "Rolex <Submariner> 5513", url: "https://x/finds/a", image: "https://img/a.jpg", price: "$9,500", place: "eBay · Leeds, UK" }],
    more: { count: 4, url: "https://x/categories/watches" },
  }];
  const subject = subjectFor("NotNew", sections, ["Watches"]);
  assert.equal(subject, "5 new finds in Watches · NotNew");
  assert.equal(subjectFor("NotNew", [{ ...sections[0], more: null }], ["Watches", "Posters", "Cameras"]), "1 new find in Watches, Posters and more · NotNew");
  const d = { siteName: "NotNew", siteUrl: "https://x", subject, intro: "Today's new finds.", sections, settingsUrl: "https://x/account#email", unsubscribeUrl: "https://x/alerts/off?t=tok" };
  const html = renderHtml(d);
  assert.ok(html.includes("Rolex &lt;Submariner&gt; 5513"));
  assert.ok(!html.includes("<Submariner>"));
  assert.ok(html.includes("See 4 more"));
  assert.ok(html.includes("https://x/alerts/off?t=tok"));
  const text = renderText(d);
  assert.ok(text.includes("$9,500 · eBay · Leeds, UK"));
  assert.ok(text.includes("Unsubscribe: https://x/alerts/off?t=tok"));
});

test("saved-find notes and subjects", async () => {
  const { endsIn, savedSubject } = await import("../src/lib/alerts/digest.ts");
  const now = new Date("2026-12-23T12:00:00Z");
  assert.equal(endsIn(new Date("2026-12-23T17:00:00Z"), now), "Ends in 5 hours");
  assert.equal(endsIn(new Date("2026-12-23T12:20:00Z"), now), "Ends in 1 hour");
  assert.equal(endsIn(new Date("2026-12-24T18:00:00Z"), now), "Ends tomorrow");
  const item = (title, note) => ({ id: title, title, url: "u", image: null, price: null, place: null, note });
  assert.equal(savedSubject("OnlyOld", { kind: "SAVED", title: "", items: [item("Rolex 5513", "Ends in 5 hours")] }), "Ending soon: Rolex 5513 · OnlyOld");
  assert.equal(savedSubject("OnlyOld", { kind: "SAVED", title: "", items: [item("A", "Sold or no longer listed"), item("B", "Sold or no longer listed")] }), "2 of your saved finds sold · OnlyOld");
  assert.equal(savedSubject("OnlyOld", { kind: "SAVED", title: "", items: [item("A", "Ends in 3 hours"), item("B", "Sold or no longer listed")] }), "1 saved find ends soon · OnlyOld");
});

test("followed search: one key per search, readable label", async () => {
  const { followKey, followLabel, parseSearch } = await import("../src/lib/search.ts");
  const a = parseSearch({ q: "Gibson Les Paul", cat: ["guitars", "amps"], max: "2000", sort: "price-asc" }, "US");
  const b = parseSearch({ cat: ["amps", "guitars"], q: "gibson les paul", max: "2000" }, "US");
  assert.equal(followKey(a), followKey(b));
  assert.equal(followKey(a), "q=gibson+les+paul&max=2000&cat=amps&cat=guitars");
  assert.equal(followLabel(a, ["Guitars", "Amps"], "USD"), "“Gibson Les Paul” · Guitars, Amps · under 2,000 USD");
  const near = parseSearch({ q: "eames", near: "Oakland", within: "25" }, "US");
  assert.equal(followLabel(near, [], "USD"), "“eames” · within 25 mi of Oakland");
  assert.ok(followKey(near).includes("within=25"));
  assert.ok(!followKey(parseSearch({ q: "eames", within: "25" }, "US")).includes("within"));
});
