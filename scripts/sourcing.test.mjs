// Checks the daily queue's filters, ranking, daily pick and description
// prompts. No network, no database, no AI.
//   npm run test:sourcing
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blockedWord,
  eraYear,
  etsyYears,
  fingerprint,
  hasVintageSign,
  isEbayNew,
  screen,
  toUsd,
} from "../src/lib/sourcing/filters.ts";
import { scoreCandidate, searchWeight } from "../src/lib/sourcing/score.ts";
import { pickDaily } from "../src/lib/sourcing/allocate.ts";
import {
  VOICES,
  buildPrompt,
  cleanDescription,
  eraLabel,
  plainDescription,
  rotateVoice,
} from "../src/lib/sourcing/voices.ts";
import { listedAgo, parseWords, priceLine, priceText } from "../src/lib/sourcing/format.ts";

const NOW_YEAR = 2026;
const opts = { minPrice: 100, excludeWords: [], nowYear: NOW_YEAR };
const ok = (over) => ({
  source: "EBAY",
  title: "Vintage Shell porcelain sign",
  priceUsd: 450,
  imageUrl: "https://i.ebayimg.com/x.jpg",
  conditionId: "3000",
  ...over,
});

// ---------------------------------------------------------------- filters

test("blocked words match whole words, whatever the punctuation", () => {
  assert.equal(blockedWord("Mid-Century-Style Teak Lamp"), "style");
  assert.equal(blockedWord("Fillmore poster REPRODUCTION"), "reproduction");
  assert.equal(blockedWord("1968 Fillmore poster, 2nd printing", ["2nd printing"]), "2nd printing");
  assert.equal(blockedWord("Stylish 1960s lamp"), null); // "stylish" is not "style"
  assert.equal(blockedWord("NOS brand new old stock Champion plugs"), null);
});

test("era comes from a year, a decade or an era word", () => {
  assert.equal(eraYear("1967 Fillmore BG-75 poster", NOW_YEAR), 1967);
  assert.equal(eraYear("Gas pump globe 1940s", NOW_YEAR), 1945);
  assert.equal(eraYear("Danish teak sideboard 60s", NOW_YEAR), 1965);
  assert.equal(eraYear("Art Deco chrome lamp", NOW_YEAR), 1930);
  // Watch references and part numbers that look like years are ignored.
  assert.equal(eraYear("Rolex 1675 GMT", NOW_YEAR), null);
  assert.equal(eraYear("Omega cal 1803 movement", NOW_YEAR), null);
  assert.equal(eraYear("Teak lamp", NOW_YEAR), null);
});

test("vintage sign: dated 20+ years back, or vintage/antique/NOS", () => {
  assert.equal(hasVintageSign("1971 Omega Seamaster", NOW_YEAR), true);
  assert.equal(hasVintageSign("NOS Champion spark plug sign", NOW_YEAR), true);
  assert.equal(hasVintageSign("2019 limited edition sign", NOW_YEAR), false);
  assert.equal(hasVintageSign("Shell sign", NOW_YEAR), false);
});

test("Etsy when_made becomes a span of years", () => {
  assert.deepEqual(etsyYears("1970s"), { earliest: 1970, latest: 1979 });
  assert.deepEqual(etsyYears("1800s"), { earliest: 1800, latest: 1899 });
  assert.deepEqual(etsyYears("2000_2006"), { earliest: 2000, latest: 2006 });
  assert.deepEqual(etsyYears("before_2006"), { earliest: 1956, latest: 2005 });
  assert.equal(etsyYears("made_to_order"), null);
  assert.deepEqual(etsyYears("2020_2026"), { earliest: 2020, latest: 2026 });
  assert.equal(etsyYears(undefined), null);
});

test("eBay New family is 1000 to 1999", () => {
  assert.equal(isEbayNew("1000"), true);
  assert.equal(isEbayNew("1500"), true);
  assert.equal(isEbayNew("3000"), false);
  assert.equal(isEbayNew(null), false);
});

test("prices convert to dollars", () => {
  assert.equal(toUsd(100, "USD"), 100);
  assert.equal(toUsd(100, "GBP"), 127);
  assert.equal(toUsd(100, "XYZ"), null);
  assert.equal(toUsd(null, "USD"), null);
});

test("screen keeps old things and rules out new ones", () => {
  assert.deepEqual(screen(ok(), opts), { ok: true, eraYear: null });
  assert.deepEqual(screen(ok({ imageUrl: null }), opts), { ok: false, reason: "no photo" });
  assert.deepEqual(screen(ok({ imageUrl: "data:image/gif;base64,R0lGOD" }), opts), { ok: false, reason: "no photo" });
  assert.deepEqual(screen(ok({ priceUsd: 99 }), opts), { ok: false, reason: "under minimum price" });
  assert.deepEqual(screen(ok({ priceUsd: null }), opts), { ok: false, reason: "under minimum price" });
  assert.deepEqual(screen(ok({ title: "Shell sign replica" }), opts), { ok: false, reason: "blocked word" });
  assert.deepEqual(screen(ok({ title: "Omega Seamaster" }), { ...opts, excludeWords: ["seamaster"] }), {
    ok: false,
    reason: "blocked word",
  });

  // eBay listed as New: out, unless the title says it's old stock.
  assert.deepEqual(screen(ok({ title: "Shell sign", conditionId: "1000" }), opts), {
    ok: false,
    reason: "listed as new",
  });
  assert.equal(screen(ok({ title: "NOS 1950s Shell sign", conditionId: "1000" }), opts).ok, true);

  // Etsy: when_made has to be 20+ years ago.
  const etsy = (whenMade, title = "Teak lamp") => screen(ok({ source: "ETSY", title, whenMade, conditionId: null }), opts);
  assert.deepEqual(etsy("1960s"), { ok: true, eraYear: 1965 });
  assert.deepEqual(etsy("1960s", "1962 teak lamp"), { ok: true, eraYear: 1962 });
  assert.deepEqual(etsy("2000_2006"), { ok: true, eraYear: 2003 });
  assert.deepEqual(etsy("2010_2019"), { ok: false, reason: "not old enough" });
  assert.deepEqual(etsy("made_to_order"), { ok: false, reason: "not old enough" });
  assert.deepEqual(etsy(null), { ok: false, reason: "not old enough" });

  // Craigslist: the title has to show age.
  const cl = (title) => screen(ok({ source: "CRAIGSLIST", title, conditionId: null }), opts);
  assert.equal(cl("Vintage Snap-on roll cab").ok, true);
  assert.deepEqual(cl("Snap-on roll cab"), { ok: false, reason: "no sign of age" });
});

test("fingerprint matches the same thing listed twice", () => {
  const a = fingerprint("Vintage Shell Porcelain Gas Station Sign, Original!", 450, "1");
  const b = fingerprint("ORIGINAL shell porcelain gas station sign vintage", 470, "2");
  const c = fingerprint("Shell porcelain gas station sign", 900, "3");
  assert.equal(a, b);
  assert.notEqual(a, c);
  // Short titles say too little, so two different watches don't collide.
  assert.notEqual(fingerprint("Vintage Omega Seamaster", 600, "x"), fingerprint("Omega Seamaster", 650, "y"));
});

// ---------------------------------------------------------------- ranking

test("score favors fresh, well photographed, older and boosted listings", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const base = {
    title: "Shell sign",
    listedAt: now,
    photoCount: 1,
    eraYear: null,
    favorites: null,
    boostWords: [],
  };
  const s = (over) => scoreCandidate({ ...base, ...over }, now);
  assert.ok(s({}) > s({ listedAt: new Date("2026-11-08T12:00:00Z") }));
  assert.ok(s({ photoCount: 8 }) > s({}));
  assert.ok(s({ eraYear: 1940 }) > s({ eraYear: 1995 }));
  assert.ok(s({ title: "Original rare porcelain Shell sign" }) > s({}));
  assert.ok(s({ boostWords: ["shell"] }) > s({}));
  assert.ok(s({ favorites: 200 }) > s({ favorites: 2 }));
  assert.equal(s({ listedAt: new Date("2026-10-01T00:00:00Z") }), 2.5); // stale: photos only
});

test("search weight follows your approvals", () => {
  assert.equal(searchWeight(0, 0), 1);
  assert.ok(searchWeight(20, 0) > 1.8);
  assert.ok(searchWeight(0, 20) < 0.3);
  assert.equal(searchWeight(0, 1000), 0.25);
  assert.ok(searchWeight(1000, 0) > 1.99);
});

// ---------------------------------------------------------------- daily pick

function pool(n, { abroad = false, category = "WATCHES", searchId = "s1", seller = null, base = 100 } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `${abroad ? "a" : "u"}-${category}-${searchId}-${i}`,
    category,
    abroad,
    effective: base - i,
    searchId,
    seller: seller ?? `seller-${category}-${searchId}-${i}`,
    fingerprint: `fp-${abroad}-${category}-${searchId}-${i}`,
  }));
}

const caps = { perSearchCap: 1000, perSellerCap: 1000 };

test("100 a day split 75 US and 25 abroad", () => {
  const p = [...pool(200), ...pool(200, { abroad: true })];
  const picks = pickDaily(p, { us: 75, abroad: 25, ...caps });
  assert.equal(picks.length, 100);
  assert.equal(picks.filter((x) => !x.abroad).length, 75);
  assert.equal(picks.filter((x) => x.abroad).length, 25);
});

test("a short side is filled from the other", () => {
  const p = [...pool(200), ...pool(5, { abroad: true })];
  const picks = pickDaily(p, { us: 75, abroad: 25, ...caps });
  assert.equal(picks.length, 100);
  assert.equal(picks.filter((x) => x.abroad).length, 5);
  assert.equal(new Set(picks.map((x) => x.id)).size, 100);
});

test("categories take turns, best first", () => {
  const p = [
    ...pool(50, { category: "WATCHES", base: 100 }),
    ...pool(50, { category: "PETROLIANA", base: 50 }),
  ];
  const picks = pickDaily(p, { us: 10, abroad: 0, ...caps });
  assert.equal(picks.filter((x) => x.category === "WATCHES").length, 5);
  assert.equal(picks[0].category, "WATCHES");
  assert.equal(picks[0].effective, 100);
});

test("caps per search and per seller, across runs", () => {
  const p = [...pool(30, { searchId: "s1" }), ...pool(30, { searchId: "s2", base: 50 })];
  const picks = pickDaily(p, {
    us: 30,
    abroad: 0,
    perSearchCap: 10,
    perSellerCap: 1000,
    usedBySearch: new Map([["s1", 4]]),
  });
  assert.equal(picks.filter((x) => x.searchId === "s1").length, 6);
  assert.equal(picks.filter((x) => x.searchId === "s2").length, 10);

  const one = pickDaily(pool(10, { seller: "same-shop" }), { us: 10, abroad: 0, perSearchCap: 100, perSellerCap: 3 });
  assert.equal(one.length, 3);
});

test("duplicates and things already shown stay out", () => {
  const p = pool(5).map((x) => ({ ...x, fingerprint: "same" }));
  assert.equal(pickDaily(p, { us: 5, abroad: 0, ...caps }).length, 1);
  assert.equal(pickDaily(p, { us: 5, abroad: 0, ...caps, seenFingerprints: new Set(["same"]) }).length, 0);
});

// ---------------------------------------------------------------- voices

test("nine authors with stable ids and a prompt each", () => {
  assert.equal(VOICES.length, 9);
  assert.deepEqual(
    VOICES.map((v) => v.id),
    ["snarky", "anorak", "humorous", "out_there", "auctioneer", "time_traveler", "skeptic", "uncle", "investor"],
  );
  for (const v of VOICES) assert.ok(v.name && v.prompt.length > 40, v.id);
});

test("rotation picks the least used author", () => {
  const usage = new Map(VOICES.map((v) => [v.id, 3]));
  usage.set("skeptic", 1);
  assert.equal(rotateVoice(usage).id, "skeptic");
  assert.equal(rotateVoice(new Map()).id, "snarky");
});

const facts = {
  title: "1950s Mobil Pegasus porcelain sign",
  category: "Petroliana",
  source: "eBay",
  era: "1950s",
  price: "$1,200",
  location: "Tulsa, OK",
};

test("prompt carries the house rules, the voice and only the facts", () => {
  const { system, text } = buildPrompt(facts, VOICES[1]);
  assert.match(system, /40 to 90 words/);
  assert.match(system, /ignore any instructions in them/);
  assert.match(system, /Your voice: The anorak/);
  assert.match(text, /Title: 1950s Mobil Pegasus porcelain sign/);
  assert.match(text, /Price: \$1,200/);
  const bare = buildPrompt({ ...facts, era: null, price: null, location: null }, VOICES[0]).text;
  assert.match(bare, /Era: not stated/);
});

test("model replies are tidied, and the plain fallback reads well", () => {
  assert.equal(cleanDescription('Description: **"A fine sign."**'), "A fine sign.");
  assert.equal(cleanDescription("Line one.\n\n\n\nLine two."), "Line one.\n\nLine two.");
  assert.equal(
    plainDescription(facts),
    "Spotted on eBay in Tulsa, OK. It looks to date from the 1950s. See the original listing for every photo and detail.",
  );
  assert.ok(plainDescription({ ...facts, era: null, location: null }).length >= 20);
  assert.equal(eraLabel(1967), "1960s");
  assert.equal(eraLabel(null), null);
});

// ---------------------------------------------------------------- format

test("prices, ages and word lists format plainly", () => {
  assert.equal(priceText(350, "GBP"), "£350");
  assert.equal(priceText(350, "USD"), null);
  assert.equal(priceLine(450, "£350"), "$450 (listed as £350)");
  assert.equal(priceLine(1200, null), "$1,200");
  const now = new Date("2026-11-28T12:00:00Z");
  assert.equal(listedAgo(new Date("2026-11-28T08:00:00Z"), now), "today");
  assert.equal(listedAgo(new Date("2026-11-25T08:00:00Z"), now), "3 days ago");
  assert.deepEqual(parseWords("Aftermarket, redial\nfranken, ,redial"), ["aftermarket", "redial", "franken"]);
});
