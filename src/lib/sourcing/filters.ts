/**
 * Pure checks that decide whether a listing belongs in the queue: old or
 * collectible, not new, $100 and up, with a photo. No network, no database,
 * no AI: scripts/sourcing.test.mjs runs these with `node --test`.
 */
import { isPhotoUrl } from "../photos";
import {
  BLOCK_WORDS,
  ERA_WORDS,
  QUEUE,
  USD_PER,
  VINTAGE_WORDS,
} from "./config";
import { moderate, type ModerationVerdict } from "./moderate";
import { isSneaker, sneakerVerdict } from "../sneakers";

/** Lowercase, strip accents, turn punctuation into single spaces. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Whole-word (or whole-phrase) match on normalized text. */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = norm(phrase);
  return p !== "" && ` ${norm(text)} `.includes(` ${p} `);
}

/** The first blocked word in a title, from the global list plus extras. */
export function blockedWord(title: string, extra: string[] = []): string | null {
  const t = ` ${norm(title)} `;
  for (const w of [...BLOCK_WORDS, ...extra]) {
    const p = norm(w);
    if (p && t.includes(` ${p} `)) return w;
  }
  return null;
}

/** How many of the given words appear in the title. */
export function countHits(title: string, words: string[]): number {
  const t = ` ${norm(title)} `;
  let n = 0;
  for (const w of new Set(words.map(norm))) if (w && t.includes(` ${w} `)) n++;
  return n;
}

/**
 * The year an item seems to come from, judged from its title: the earliest
 * plausible year ("1967"), else a decade ("1960s", "60s"), else an era word
 * ("art deco"). Years before 1850 are ignored because watch references and
 * part numbers look like them (Rolex 1675, 1803).
 */
export function eraYear(title: string, nowYear: number): number | null {
  const t = norm(title);
  const years: number[] = [];
  for (const m of t.matchAll(/\b(18[5-9]\d|19\d\d|20[0-2]\d)\b/g)) {
    const y = Number(m[1]);
    if (y <= nowYear) years.push(y);
  }
  if (years.length) return Math.min(...years);
  for (const m of t.matchAll(/\b(18[5-9]0|19\d0|20[0-2]0)s\b/g)) {
    years.push(Number(m[1]) + 5);
  }
  for (const m of t.matchAll(/\b([2-9]0)s\b/g)) years.push(1900 + Number(m[1]) + 5);
  if (years.length) return Math.min(...years);
  for (const [w, y] of ERA_WORDS) if (hasPhrase(t, w)) return y;
  return null;
}

/** True when the title dates the item 20+ years back or calls it vintage. */
export function hasVintageSign(title: string, nowYear: number): boolean {
  const y = eraYear(title, nowYear);
  if (y !== null && y <= nowYear - QUEUE.minAgeYears) return true;
  return VINTAGE_WORDS.some((w) => hasPhrase(title, w));
}

/**
 * Etsy's when_made as a span of years: "1970s", "2000_2006", "before_2006",
 * "1800s" (a century). made_to_order and unknown values give null.
 */
export function etsyYears(whenMade: string | null | undefined): {
  earliest: number;
  latest: number;
} | null {
  if (!whenMade || whenMade === "made_to_order") return null;
  let m = whenMade.match(/^before_(\d{4})$/);
  if (m) return { earliest: Number(m[1]) - 50, latest: Number(m[1]) - 1 };
  m = whenMade.match(/^(\d{4})_(\d{4})$/);
  if (m) return { earliest: Number(m[1]), latest: Number(m[2]) };
  m = whenMade.match(/^(\d{4})s$/);
  if (m) {
    const y = Number(m[1]);
    // Etsy uses decades back to the 1900s, then centuries (1800s, 1700s).
    return y < 1900 && y % 100 === 0
      ? { earliest: y, latest: y + 99 }
      : { earliest: y, latest: y + 9 };
  }
  return null;
}

/** eBay condition ids 1000 to 1999 are the New family. */
export function isEbayNew(conditionId: string | null | undefined): boolean {
  const id = Number(conditionId);
  return !!conditionId && Number.isFinite(id) && id >= 1000 && id < 2000;
}

/** A price in US dollars, using the source's own conversion when it gave one. */
export function toUsd(amount: number | null, currency: string | null | undefined): number | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  const rate = USD_PER[(currency ?? "USD").toUpperCase()];
  return rate ? Math.round(amount * rate * 100) / 100 : null;
}

/**
 * A key that two listings of the same thing share, even across sites: the
 * title's distinctive words, sorted, plus a price band (each band is a
 * doubling, so $450 and $470 match but $450 and $900 don't). Titles with
 * fewer than four distinctive words ("Vintage Omega Seamaster") say too
 * little to match on, so they get a key of their own from `id`.
 */
const FILLER = new Set([
  "the", "a", "an", "and", "of", "for", "with", "in", "on", "by", "to",
  "vintage", "antique", "original", "rare", "old", "nice", "great", "look",
  "lk", "free", "shipping", "ship", "new", "used", "authentic", "genuine",
]);
export function fingerprint(title: string, priceUsd: number | null, id = ""): string {
  const words = [...new Set(norm(title).split(" "))]
    .filter((w) => w.length > 1 && !FILLER.has(w))
    .sort()
    .slice(0, 12);
  if (words.length < 4) return `id:${id || words.join(" ")}`;
  const band = priceUsd && priceUsd > 0 ? Math.round(Math.log2(priceUsd)) : "x";
  return `${words.join(" ")}|${band}`;
}

/** What the screen needs to know about one listing. */
export type ScreenInput = {
  source: string; // a SourceSite value: "EBAY", "ETSY", "REVERB", "HAMB"...
  title: string;
  priceUsd: number | null;
  imageUrl: string | null;
  conditionId?: string | null;
  whenMade?: string | null;
  /** A year field the source gives apart from the title (Reverb). */
  yearHint?: string | null;
  /** The site's own rules only allow old things (the HAMB: pre-1965). */
  oldItemsOnly?: boolean;
  /** For shop-scoped moderation rules. */
  url?: string | null;
  shop?: string | null;
};

export type ScreenResult =
  | { ok: true; eraYear: number | null; hold?: ModerationVerdict }
  | { ok: false; reason: ScreenReason };

export type ScreenReason =
  | "no photo"
  | "under minimum price"
  | "blocked word"
  | "refused"
  | "listed as new"
  | "not old enough"
  | "no sign of age";

/**
 * Keep only things that are collectible or interesting and not new:
 * - every source: a photo, $100+ (or the search's minimum), no blocked word;
 * - eBay: not in the New condition family, unless the title dates it 20+
 *   years back or says vintage, antique or NOS (unused old stock is fine);
 * - Etsy: when_made at least 20 years ago (Etsy's own vintage rule), so
 *   handmade and made-to-order listings never get in;
 * - Reverb: not brand new or B-stock, and its year field or title dates it
 *   20+ years back or says vintage;
 * - forums whose own rules only allow old things (the HAMB): nothing more;
 * - sneakers (src/lib/sneakers.ts): secondary market by their own rule;
 * - everything else (Craigslist, other forums, GSA surplus): no condition
 *   field, so the title must date it or say vintage.
 */
export function screen(
  item: ScreenInput,
  opts: { minPrice: number; excludeWords: string[]; nowYear: number },
): ScreenResult {
  if (!isPhotoUrl(item.imageUrl)) return { ok: false, reason: "no photo" };
  if (item.priceUsd === null || item.priceUsd < opts.minPrice) {
    return { ok: false, reason: "under minimum price" };
  }
  if (blockedWord(item.title, opts.excludeWords)) {
    return { ok: false, reason: "blocked word" };
  }
  // config/moderation-rules.json: block rules refuse, review rules queue with a hold.
  const ruled = moderate({ title: item.title, url: item.url, shop: item.shop, imageUrl: item.imageUrl });
  if (ruled?.action === "block") return { ok: false, reason: "refused" };
  const hold = ruled ? { hold: ruled } : {};

  const titleYear = eraYear(item.title, opts.nowYear);
  const cutoff = opts.nowYear - QUEUE.minAgeYears;

  // Sneakers have their own secondary-market rule: a 2015 pair is old to a
  // sneakerhead, a 2026 drop is not, and the 20-year rule would refuse both.
  if (isSneaker(item.title)) {
    const worn = item.source === "EBAY" && !!item.conditionId && !isEbayNew(item.conditionId);
    const v = sneakerVerdict({ title: item.title, condition: worn ? "USED_GOOD" : null }, opts.nowYear);
    return v.ok ? { ok: true, eraYear: titleYear, ...hold } : { ok: false, reason: "listed as new" };
  }

  if (item.source === "EBAY") {
    if (isEbayNew(item.conditionId) && !hasVintageSign(item.title, opts.nowYear)) {
      return { ok: false, reason: "listed as new" };
    }
    return { ok: true, eraYear: titleYear, ...hold };
  }

  if (item.source === "ETSY") {
    const span = etsyYears(item.whenMade);
    if (!span || span.latest > cutoff) return { ok: false, reason: "not old enough" };
    const mid = Math.round((span.earliest + span.latest) / 2);
    return { ok: true, eraYear: titleYear ?? mid, ...hold };
  }

  if (item.source === "REVERB" && /brand.?new|b.?stock/i.test(item.conditionId ?? "")) {
    return { ok: false, reason: "listed as new" };
  }

  if (item.oldItemsOnly) return { ok: true, eraYear: titleYear, ...hold };

  const dated = item.yearHint ? `${item.yearHint} ${item.title}` : item.title;
  if (!hasVintageSign(dated, opts.nowYear)) {
    return { ok: false, reason: "no sign of age" };
  }
  return { ok: true, eraYear: titleYear ?? eraYear(dated, opts.nowYear), ...hold };
}
