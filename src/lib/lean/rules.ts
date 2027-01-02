/**
 * The finds rules, as code: what is left out, how a day's finds are spread over
 * shops and countries, and what may be featured. Pure, covered by
 * scripts/lean-finds.test.mjs.
 */
import { externalIdOf } from "../feeds/shopify";
import { sentences, unsupportedNumbers } from "../sourcing/voices";
import type { Candidate } from "./page";

export type LeanShop = {
  name: string;
  host: string;
  type: "woo" | "shopify" | "html" | "sitemap" | "rss";
  country: string;
  currency?: string;
  /** Used when the model's category isn't on the site; an exact path from notnew.com/categories. */
  category: string;
  /** Pages that list items, newest first (html), or sitemap / feed addresses. */
  listing?: string[];
  /** Regular expressions, as text. */
  link?: string;
  /** Instead of link: one item on the listing page, with named groups url and (optional) price. */
  card?: string;
  skipLink?: string;
  skipTitle?: string;
  onlyTitle?: string;
  price?: string;
  title?: string;
  titleCut?: string;
  photo?: string;
  maxPerRun?: number;
  minPriceUsd?: number;
  /** The shop sells recent things worth having (signed, limited, sold out): no year limit. */
  newerOk?: boolean;
  off?: string;
};

export type Picked = Candidate & { shop: LeanShop; usd: number };

const COMMON =
  /\b(reproduction|replicas?|repro|reprints?|re-?issued? print|facsimile|new in box|brand new|nwt|gift (card|certificate|voucher)|e-?gift|shipping|postage|deposit|lay-?by|lay-?away|made to order|made to measure|custom (order|made|build)|t-?shirts?|stickers?|decals?|magnets?|candles?|key ?chains?|key ?rings?|tote bag|gift wrap|replacement (part|glass|cover|shade|band|strap|stylus)|repair (service|kit)|restoration service|appraisal|consultation|subscription|digital download|pdf|calendar|greeting cards?|test (product|item|listing)|sample product|mystery (box|lot)|donation|in the style of|(style|inspired) (lamp|chair|table|sofa)|new old stock parts?)\b/i;
// The site's gun rule covers firearms; shops also list these under plain militaria.
// Selling ivory is banned or needs papers in the US, UK and EU; the word is also a colour.
const IVORY = /\bivory\b(?![\s-]*(?:dial|enamel|colou?r|white|cream|leather|silk|wool|lace|satin|cotton|velvet|boucl|upholster|linen|glaze|paint|lacquer|finish|ground|field|rug|porcelain|ceramic|face|shade|coast|tower|telephone|bakelite|plastic))|\bsperm whale\b/i;
const GUNLIKE = /\b(flare (guns?|pistols?)|signal pistols?|air (guns?|rifles?)|bb guns?|starter pistols?|blank[- ]firing|deactivated|smg|shell casings?)\b/i;
const COPY = /\b(reproduction|reproduced|replica|re-?creat(ed|ion)|re-?issue|newly made|aged to look)\b/i;
const NOT_COPY = /\b(not?|never|isn't|aren't|beware|unlike|original)\b/i;
const SOLD = /^\W*(sold|reserved|on hold|hold|pending)\b(?! sign)|[-–|:([*]\s*(sold|reserved|on hold|sale pending)\b\W*$|\bsold out\W*$/i;
const COLLECTIBLE =
  /\b(limited edition|numbered|signed|autograph(ed)?|race[- ](used|worn)|game[- ](used|worn)|stage[- ](used|played|worn)|screen[- ]used|flown|sold out|discontinued|one[- ]of[- ]a[- ]kind|first (edition|printing|pressing)|artist'?s proof|prototype|ltd\.? ed|graded|cgc|cbcs|psa|afa)\b/i;

export function yearsIn(text: string): number[] {
  return [...text.matchAll(/(?<![\d$£€.,#])(1[5-9]\d\d|20[0-4]\d)(?=s?\b)(?![.,]\d)/g)].map((m) => Number(m[1]));
}

/** Does the seller say, lower down, that this is a copy? "Not a reproduction" and signed or numbered replicas are fine. */
export function saysCopy(c: Candidate): boolean {
  if (COLLECTIBLE.test(c.title)) return false;
  return sentences(c.sellerText ?? "").some((s) => COPY.test(s) && !NOT_COPY.test(s));
}

/** Why this item is left out, or null to keep it. Price is in dollars. */
export function leftOut(c: Candidate, shop: LeanShop, usd: number | null, minPriceUsd: number): string | null {
  if (SOLD.test(c.title)) return "sold";
  if (shop.skipTitle && new RegExp(shop.skipTitle, "i").test(c.title)) return "shop rule";
  if (shop.onlyTitle && !new RegExp(shop.onlyTitle, "i").test(c.title)) return "shop rule";
  if (usd === null) return "no price";
  if (usd < (shop.minPriceUsd ?? minPriceUsd)) return "too cheap";
  // 999,999 and 1,234,567 stand for "ask us".
  if (usd > 2_000_000 || /^(9{5,}|1234567?8?9?)$/.test(String(Math.round(c.amount ?? 0)))) return "placeholder price";
  if (!c.imageUrl) return "no photo";
  if (COMMON.test(c.title)) return "common item";
  if (GUNLIKE.test(c.title)) return "gun";
  if (IVORY.test(c.title)) return "ivory";
  if (saysCopy(c)) return "reproduction";
  const years = yearsIn(c.title);
  if (!shop.newerOk && years.length && Math.min(...years) >= 1995 && !COLLECTIBLE.test(`${c.title} ${c.sellerText ?? ""}`)) return "recent, not collectible";
  return null;
}

/** Two listings of the same thing in one run: same shop words, punctuation aside. */
export function titleKey(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}

/** "Plow plane — Buy Antique Tools" without the shop's own name on the end. */
export function withoutShopName(title: string, shop: string): string {
  const esc = shop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return title.replace(new RegExp(`\\s*[-–—|:]\\s*(the )?${esc}\\s*$`, "i"), "").trim();
}

export function urlKey(url: string): string | null {
  try {
    return externalIdOf(url);
  } catch {
    return null;
  }
}

/** A different order of shops each day, the same for a given day. */
export function rotate<T>(list: T[], day: number): T[] {
  if (!list.length) return [];
  // A step that shares no factor with the length visits every shop, and puts neighbours in the file far apart.
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let step = Math.max(1, Math.floor(list.length * 0.382));
  while (gcd(step, list.length) !== 1) step++;
  return list.map((_, i) => list[(day + i * step) % list.length]);
}

/** Shops read longest ago first (never read comes before all), otherwise in the order given. */
export function longestAgoFirst<T extends { host: string }>(shops: T[], lastRead: Record<string, string>): T[] {
  return [...shops].sort((a, b) => (lastRead[a.host] ?? "").localeCompare(lastRead[b.host] ?? ""));
}

/**
 * Should another shop from this country still be read today? With a tenth to spare, because some
 * finds are dropped later as repeats. Shops left unread keep their stock for another day.
 */
export function stillNeeded(found: { us: number; abroad: number }, country: string, opts: { target: number; minUsShare: number }): boolean {
  const want = opts.target * 1.1;
  const abroadMax = want * (1 - opts.minUsShare);
  if (country !== "US" && found.abroad >= abroadMax) return false;
  return found.us + Math.min(found.abroad, abroadMax) < want;
}

/**
 * One item per shop per round, so a big shop can't crowd out the rest, until the
 * target is met. Shops abroad stop once they fill their share of the target.
 */
export function pickFinds(
  byShop: { shop: LeanShop; items: Picked[] }[],
  opts: { target: number; maxPerShop: number; minUsShare: number },
): Picked[] {
  const abroadMax = Math.floor(opts.target * (1 - opts.minUsShare));
  const out: Picked[] = [];
  const taken = new Map<string, number>();
  let abroad = 0;
  for (let round = 0; round < opts.maxPerShop && out.length < opts.target; round++) {
    for (const { shop, items } of byShop) {
      if (out.length >= opts.target) break;
      const n = taken.get(shop.host) ?? 0;
      const item = items[round];
      if (!item || n >= Math.min(opts.maxPerShop, shop.maxPerRun ?? opts.maxPerShop)) continue;
      const away = shop.country !== "US";
      if (away && abroad >= abroadMax) continue;
      if (away) abroad++;
      taken.set(shop.host, n + 1);
      out.push(item);
    }
  }
  return enforceUsShare(out, opts.minUsShare);
}

/** Drops the last abroad finds until US sellers hold their share, whatever was lost along the way. */
export function enforceUsShare<T extends { shop: { country: string } }>(items: T[], minUsShare: number): T[] {
  if (minUsShare <= 0) return items;
  const us = items.filter((i) => i.shop.country === "US").length;
  const abroadMax = Math.floor((us * (1 - minUsShare)) / minUsShare);
  let abroad = 0;
  return items.filter((i) => i.shop.country === "US" || ++abroad <= abroadMax);
}

const pathKey = (p: string) =>
  p.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/,/g, "").toLowerCase().split(">").map((s) => s.trim().replace(/\s+/g, " ")).join(" > ");

/** The live site's spelling of a category path, or null when the site has no such category. */
export function exactCategory(given: string | null | undefined, tree: string[]): string | null {
  if (!given) return null;
  const k = pathKey(given);
  return tree.find((t) => pathKey(t) === k) ?? null;
}

/** Why the model's note can't be used, or null when it is fine. */
export function badNote(note: string, c: Candidate): string | null {
  const words = note.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return "too short";
  if (words.length > 18) return "too long: use 12 words or fewer";
  if (/["“”]|https?:|\n/.test(note)) return "no quotation marks, links or line breaks";
  if (/\b(I|we|my|our|you|your)\b/i.test(note)) return "don't speak as a person or to the reader";
  if (/\b(seller|listing|listed|title|stated|specified|(further|no|more) details?|description)\b/i.test(note)) return "describe the thing, not the listing or what it leaves out";
  const odd = unsupportedNumbers(note, { title: c.title, sellerText: c.sellerText });
  return odd.length ? `these numbers aren't in the listing: ${odd.join(", ")}` : null;
}

const NOTABLE: [RegExp, number][] = [
  [/\bone of (only )?(a few|two|three|four|five|six|seven|eight|nine|ten|\d+)\b|\bonly (known|surviving|example|\d+|two|three|four|five)\b/i, 5],
  [/\b(prototype|one[- ]of[- ]a[- ]kind|unique example|flown (in|to|on|aboard)|race[- ](used|worn)|stage[- ]played)\b/i, 4],
  [/\b(extremely|exceptionally|incredibly|very|exceedingly) (rare|scarce)\b|\brarest\b|\brarely (seen|found|offered)\b/i, 3],
  [/\b(provenance|belonged to|owned by|museum|hand[- ]signed|first (edition|printing|pressing))\b/i, 2],
  [/\b(rare|scarce|all original|unrestored|untouched)\b/i, 1],
];
const SALES = /\b(shipping|returns?|payment|call us|contact|email|click|price|offer|sale|discount|we |our |my |i |please|guarantee)\b/i;

/** The seller's own sentence that makes the case for featuring, with how strong it is. */
export function featureReason(c: Candidate): { score: number; reason: string } | null {
  let best: { score: number; reason: string } | null = null;
  for (const raw of sentences(c.sellerText ?? "")) {
    const s = raw.replace(/\s+/g, " ").replace(/^[-•*\s]+/, "").trim();
    if (s.length < 40 || s.length > 200 || SALES.test(s)) continue;
    const score = NOTABLE.reduce((n, [re, v]) => n + (re.test(s) ? v : 0), 0);
    if (score > (best?.score ?? 2)) best = { score, reason: s };
  }
  return best;
}

/** The strongest few, at most one per shop. */
export function chooseFeatured<T extends Picked>(items: T[], max: number): Map<T, string> {
  const shops = new Set<string>();
  const out = new Map<T, string>();
  const ranked = items.flatMap((i) => {
    const f = featureReason(i);
    return f ? [{ i, ...f }] : [];
  }).sort((a, b) => b.score - a.score);
  for (const { i, reason } of ranked) {
    if (out.size >= max) break;
    if (shops.has(i.shop.host)) continue;
    shops.add(i.shop.host);
    out.set(i, reason);
  }
  return out;
}
