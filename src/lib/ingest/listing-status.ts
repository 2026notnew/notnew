/**
 * Pure, deterministic helpers that decide whether a source listing is still
 * up. No network, no database, no runtime imports: the listing checker and
 * the Craigslist adapter call these, and scripts/listing-status.test.mjs
 * runs them against saved pages with `node --test`.
 */

/** Why a listing counts as gone. Stored in Find.sourceGoneReason. */
export type GoneReason =
  | "SOLD_OUT" // the source says it sold (Etsy sold_out, eBay out of stock)
  | "ENDED" // the seller ended it (eBay end date passed, Etsy inactive)
  | "EXPIRED" // the posting ran out (Craigslist, Etsy)
  | "DELETED" // the seller deleted it (Craigslist)
  | "FLAGGED" // the site took it down (Craigslist)
  | "RESERVED" // a shop marked it reserved or on hold
  | "NOT_FOUND"; // the listing's page or item no longer exists

export type Verdict =
  | { state: "live" }
  | { state: "gone"; reason: GoneReason }
  | { state: "unknown"; why: string; blocked?: boolean };

const GONE_TEXT: Record<GoneReason, string> = {
  SOLD_OUT: "has sold",
  ENDED: "has ended",
  EXPIRED: "has expired",
  DELETED: "was deleted by the seller",
  FLAGGED: "was taken down",
  RESERVED: "is on hold for another buyer",
  NOT_FOUND: "is gone",
};

/** "has sold", "has expired" and so on, for the Too Late banner. */
export function goneText(reason: string | null | undefined): string | null {
  return reason && reason in GONE_TEXT ? GONE_TEXT[reason as GoneReason] : null;
}

// ---------------------------------------------------------------- Blocks

// Statuses that mean "you may not ask", not "it's gone": forbidden, proxy
// auth, rate limited, legal block, unavailable.
const BLOCK_STATUS = new Set([403, 407, 429, 451, 503]);
const BLOCK_TEXT =
  /<title>\s*blocked\s*<\/title>|request has been blocked|has been (?:automatically )?blocked|automatically blocked|access denied|unusual activity|verify (?:that )?you(?:'re| are) (?:a )?human/i;

/**
 * Did the source refuse to answer? A block never says anything about the
 * listing, so every checker treats it as "unknown", never as gone, even when
 * the block page comes with a 404.
 */
export function isBlocked(status: number, body = ""): boolean {
  return BLOCK_STATUS.has(status) || BLOCK_TEXT.test(body.slice(0, 20_000));
}

// ---------------------------------------------------------------- Craigslist

export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : null;
}

/** Items of a Craigslist search RSS feed. */
export function parseRssItems(xml: string): {
  link: string;
  title: string;
  image: string | null;
}[] {
  const out: { link: string; title: string; image: string | null }[] = [];
  for (const m of xml.matchAll(/<item[\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const about = block.match(/<item[^>]*rdf:about=["']([^"']+)["']/i)?.[1];
    const link = about ?? tag(block, "link");
    const title = tag(block, "title");
    const image =
      block.match(/<enc:enclosure[^>]*rdf:resource=["']([^"']+)["']/i)?.[1] ??
      block.match(/<enclosure[^>]*url=["']([^"']+)["']/i)?.[1] ??
      null;
    if (link && title) out.push({ link, title, image });
  }
  return out;
}

export function parsePrice(title: string): number | null {
  const m = title.match(/\$\s?([\d,]+)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isNaN(n) ? null : n;
}

export function parseLocation(title: string): string | null {
  // CL titles often end with "(neighborhood)".
  const m = title.match(/\(([^)]+)\)\s*$/);
  return m ? m[1].trim() : null;
}

export function cleanTitle(title: string): string {
  return title
    .replace(/\s*\$\s?[\d,]+\s*$/, "")
    .replace(/\s*\([^)]+\)\s*$/, "")
    .trim();
}

/** Site subdomain and posting id of a Craigslist posting URL, or null. */
export function parseCraigslistUrl(
  raw: string,
): { site: string; postingId: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const m = host.match(/^([a-z0-9-]+)\.craigslist\.org$/);
  if (!m || m[1] === "www" || m[1] === "images") return null;
  const id = u.pathname.match(/\/(\d{8,12})\.html$/)?.[1];
  if (!id) return null;
  return { site: m[1], postingId: id };
}

const CL_LIVE =
  /id=["']postingbody["']|class=["'][^"']*\bpostingtitletext\b|id=["']titletextonly["']/i;
const CL_REMOVED: [RegExp, GoneReason][] = [
  [/deleted by (?:its|the) author/i, "DELETED"],
  [/this posting has expired/i, "EXPIRED"],
  [/flagged for removal/i, "FLAGGED"],
];

/**
 * Judge a Craigslist posting page from its HTTP status and HTML.
 * Only positive evidence marks a posting gone: a 404/410, or Craigslist's own
 * removed-posting text. Blocks, rate limits, errors and pages we don't
 * recognise come back "unknown", so they never trigger the banner.
 */
export function classifyCraigslistPage(status: number, html: string): Verdict {
  const live = CL_LIVE.test(html);
  if (status >= 200 && status < 300 && live) return { state: "live" };
  // Before any "gone" rule: a block page can arrive with a 404.
  if (isBlocked(status, html)) {
    return {
      state: "unknown",
      why: BLOCK_STATUS.has(status) ? `HTTP ${status}` : `block page (HTTP ${status})`,
      blocked: true,
    };
  }
  if (!live) {
    for (const [re, reason] of CL_REMOVED) {
      if (re.test(html)) return { state: "gone", reason };
    }
  }
  if (status === 404 || status === 410) return { state: "gone", reason: "NOT_FOUND" };
  return { state: "unknown", why: `HTTP ${status}, not a posting page` };
}

export type SearchResult = {
  url: string;
  title: string; // cleaned, without price or neighborhood
  price: number | null;
  location: string | null;
  image: string | null;
};

/**
 * Results of a Craigslist search, from either the RSS feed or the plain-HTML
 * result list Craigslist serves to browsers without JavaScript.
 */
export function parseSearchResults(body: string): SearchResult[] {
  if (/<item[\s>]/i.test(body)) {
    return parseRssItems(body).map(({ link, title, image }) => {
      const noPrice = title.replace(/\s*\$\s?[\d,]+\s*$/, "");
      return {
        url: link,
        title: cleanTitle(title) || title,
        price: parsePrice(title),
        location: parseLocation(noPrice),
        image,
      };
    });
  }
  const out: SearchResult[] = [];
  for (const m of body.matchAll(
    /<li[^>]*class=["'][^"']*cl-static-search-result[^"']*["'][\s\S]*?<\/li>/gi,
  )) {
    const block = m[0];
    const href = block.match(/<a[^>]+href=["']([^"']+)["']/i)?.[1];
    const title =
      block.match(/class=["']title["'][^>]*>([\s\S]*?)</i)?.[1] ??
      block.match(/<li[^>]*title=["']([^"']+)["']/i)?.[1];
    if (!href || !title) continue;
    const price = block.match(/class=["']price["'][^>]*>([\s\S]*?)</i)?.[1];
    const loc = block.match(/class=["']location["'][^>]*>([\s\S]*?)</i)?.[1];
    out.push({
      url: decode(href),
      title: decode(title),
      price: price ? parsePrice(decode(price)) : null,
      location: loc ? decode(loc).replace(/\s+/g, " ") || null : null,
      image: null,
    });
  }
  return out;
}

/** Lower-case words only, so cosmetic differences don't matter. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Search words for finding a relisting: the title's first ten words. */
export function relistQuery(title: string): string {
  return normalizeText(cleanTitle(title)).split(" ").slice(0, 10).join(" ");
}

/**
 * The photo id inside a Craigslist image URL, without the size suffix, e.g.
 * images.craigslist.org/00K0K_abc123_0CI0t2_600x450.jpg -> 00K0K_abc123_0CI0t2.
 */
export function craigslistImageKey(url: string): string | null {
  const m = url.match(
    /images\.craigslist\.org\/(?:[^/?#]*\/)?([A-Za-z0-9]+_[A-Za-z0-9_]+?)_\d+x\d+[a-z]?\.(?:jpe?g|png|webp)/i,
  );
  return m ? m[1] : null;
}

export type RelistFind = {
  title: string;
  price: number | null;
  location: string | null;
  images: string[]; // any of the find's image URLs; only Craigslist ones count
  postingId: string;
};

/**
 * Pick the one search result that is the same item, relisted. Conservative:
 * - same title (ignoring case and punctuation) and same price, and not a
 *   different neighborhood when both show one; or
 * - the same Craigslist photo plus the same title or the same price.
 * If no result, or more than one, qualifies, there is no relisting.
 */
export function pickRelisting(
  find: RelistFind,
  results: SearchResult[],
): { match: SearchResult | null; why: string } {
  const title = normalizeText(cleanTitle(find.title));
  const loc = find.location ? normalizeText(find.location) : null;
  const keys = new Set(
    find.images.map(craigslistImageKey).filter((k): k is string => !!k),
  );

  const seen = new Set<string>();
  const matches: SearchResult[] = [];
  for (const r of results) {
    const posting = parseCraigslistUrl(r.url);
    if (!posting || posting.postingId === find.postingId) continue;
    if (seen.has(posting.postingId)) continue;
    seen.add(posting.postingId);

    const sameTitle = title.length > 0 && normalizeText(r.title) === title;
    const samePrice = find.price != null && r.price != null && find.price === r.price;
    const rKey = r.image ? craigslistImageKey(r.image) : null;
    const samePhoto = !!rKey && keys.has(rKey);
    const rLoc = r.location ? normalizeText(r.location) : null;
    const placeOk = !loc || !rLoc || loc === rLoc;

    if ((sameTitle && samePrice && placeOk) || (samePhoto && (sameTitle || samePrice))) {
      matches.push(r);
    }
  }

  if (matches.length === 1) return { match: matches[0], why: "one strong match" };
  if (matches.length > 1) return { match: null, why: `${matches.length} matches, ambiguous` };
  return { match: null, why: "no match" };
}

// ---------------------------------------------------------------- eBay

/** Browse API item path for a find: RESTful id if we have one, else legacy id. */
export function ebayItemPath(externalId: string | null, url: string): string | null {
  if (externalId && /^v1\|\d+\|\d+$/.test(externalId)) {
    return `/buy/browse/v1/item/${encodeURIComponent(externalId)}`;
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)ebay\.[a-z.]+$/i.test(u.hostname)) return null;
  const id = u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{9,15})(?:$|[/?])/)?.[1];
  return id ? `/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=${id}` : null;
}

type EbayItemBody = {
  itemEndDate?: string;
  estimatedAvailabilities?: { estimatedAvailabilityStatus?: string }[];
  errors?: { errorId?: number }[];
};

/**
 * Judge an eBay Browse API item response. The Browse API answers 404 for
 * items that can no longer be bought (ended, sold, removed), so a 404 that
 * carries eBay's own error list counts as gone.
 */
export function classifyEbayItem(status: number, body: unknown, now = Date.now()): Verdict {
  const b = (body ?? {}) as EbayItemBody;
  if (status === 200) {
    if (b.itemEndDate && Date.parse(b.itemEndDate) < now) {
      return { state: "gone", reason: "ENDED" };
    }
    const av = b.estimatedAvailabilities ?? [];
    if (av.length > 0 && av.every((a) => a.estimatedAvailabilityStatus === "OUT_OF_STOCK")) {
      return { state: "gone", reason: "SOLD_OUT" };
    }
    return { state: "live" };
  }
  if ((status === 404 || status === 410) && Array.isArray(b.errors) && b.errors.length > 0) {
    return { state: "gone", reason: "NOT_FOUND" };
  }
  return { state: "unknown", why: `HTTP ${status}`, blocked: isBlocked(status) };
}

// ---------------------------------------------------------------- Etsy

export function etsyListingId(externalId: string | null, url: string): string | null {
  const fromId = externalId?.match(/^etsy:(\d+)$/)?.[1];
  if (fromId) return fromId;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)etsy\.com$/i.test(u.hostname)) return null;
  return u.pathname.match(/\/listing\/(\d+)/)?.[1] ?? null;
}

/** Judge an Etsy Open API v3 getListing response by the listing's state. */
export function classifyEtsyListing(status: number, body: unknown): Verdict {
  // Only Etsy's own JSON answer counts; an HTML 404 is someone else's page.
  if (status === 404 && body && typeof body === "object") {
    return { state: "gone", reason: "NOT_FOUND" };
  }
  if (status !== 200) {
    return { state: "unknown", why: `HTTP ${status}`, blocked: isBlocked(status) };
  }
  const state = String((body as { state?: unknown } | null)?.state ?? "").toLowerCase();
  switch (state) {
    case "active":
      return { state: "live" };
    case "sold_out":
      return { state: "gone", reason: "SOLD_OUT" };
    case "expired":
      return { state: "gone", reason: "EXPIRED" };
    case "inactive":
      return { state: "gone", reason: "ENDED" };
    case "removed":
      return { state: "gone", reason: "DELETED" };
    default:
      return { state: "unknown", why: `listing state "${state || "missing"}"` };
  }
}

// ---------------------------------------------------------------- Shop pages

/**
 * Per-shop extras for the generic page check. Most shops need none: the
 * generic rules below cover schema.org availability, 404/410 and redirects.
 */
export type ShopRules = {
  /** Extra "gone" text, only for shops whose sold pages were seen to use it. */
  soldText?: RegExp[];
  reservedText?: RegExp[];
  /** Text only a buyable page shows (an "Add to basket" button), for shops with no machine-readable availability. Sold/reserved text and 404s still win. */
  liveText?: RegExp[];
};

const SCHEMA_GONE = /^(SoldOut|OutOfStock|Discontinued)$/i;
const SCHEMA_LIVE = /^(InStock|LimitedAvailability|OnlineOnly|InStoreOnly|PreOrder|PreSale|BackOrder)$/i;
const CHALLENGE =
  /<title>\s*(Just a moment|Attention Required|Access denied|Pardon Our Interruption)|cf-chl-|captcha-delivery|px-captcha/i;

function asArray<T>(x: T | T[] | undefined | null): T[] {
  return x == null ? [] : Array.isArray(x) ? x : [x];
}

function typeIs(node: Record<string, unknown>, t: string): boolean {
  return asArray(node["@type"] as string | string[]).some((x) => String(x).toLowerCase() === t);
}

/** schema.org availability of the page's main Product, from JSON-LD, microdata or meta tags. */
export function schemaAvailability(html: string): string | null {
  for (const m of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes: Record<string, unknown>[] = [];
    const walk = (x: unknown) => {
      for (const n of asArray(x as Record<string, unknown> | Record<string, unknown>[])) {
        if (!n || typeof n !== "object") continue;
        nodes.push(n);
        if (n["@graph"]) walk(n["@graph"]);
      }
    };
    walk(data);
    // The first Product on the page is the listing; later ones are "you may also like".
    const product = nodes.find((n) => typeIs(n, "product") || typeIs(n, "individualproduct"));
    if (!product) continue;
    for (const offer of asArray(product.offers as Record<string, unknown> | Record<string, unknown>[])) {
      const nested = asArray(offer?.offers as Record<string, unknown> | Record<string, unknown>[]);
      for (const o of [offer, ...nested]) {
        const av = o && typeof o === "object" ? String(o.availability ?? "") : "";
        // Some shops write it protocol-relative: "//schema.org/InStock" (jimbodetools.com).
        // Trimmed first: vinterior.co's carries whitespace before "http" (10 live pages unread on 2026-12-29).
        const v = av.trim().replace(/^(?:https?:)?\/\/schema\.org\//i, "");
        if (v) return v;
      }
    }
  }
  const micro =
    html.match(/itemprop=["']availability["'][^>]*(?:href|content)=["'](?:(?:https?:)?\/\/schema\.org\/)?([A-Za-z][A-Za-z _-]*)/i) ??
    html.match(/(?:href|content)=["'](?:(?:https?:)?\/\/schema\.org\/)?([A-Za-z][A-Za-z _-]*)["'][^>]*itemprop=["']availability["']/i);
  // Merchant-feed spellings ("in stock", "out_of_stock") read as the schema.org names.
  if (micro) return micro[1].replace(/[^A-Za-z]/g, "");
  const meta = html.match(/property=["'](?:product|og):availability["'][^>]*content=["']([^"']+)/i);
  if (meta) {
    const v = meta[1].toLowerCase().replace(/[^a-z]/g, "");
    if (v === "instock" || v === "available") return "InStock";
    if (v === "outofstock" || v === "oos" || v === "soldout") return "OutOfStock";
  }
  return null;
}

/** WooCommerce shops print "stockstatus":"outofstock" in their analytics data. */
function wooStockStatus(html: string): "live" | "gone" | null {
  const m = html.match(/"stock_?status"\s*:\s*"(instock|outofstock|onbackorder)"/i);
  if (!m) return null;
  return m[1].toLowerCase() === "outofstock" ? "gone" : "live";
}

/**
 * WooCommerce's single-product template wraps the listing in
 * <div id="product-123" class="product type-product ... instock">, the stock
 * status being one of the classes. Only that id'd wrapper counts: related
 * products further down are plain <li class="product ... outofstock">.
 */
function wooProductClass(html: string): "live" | "gone" | null {
  for (const m of html.matchAll(/<[a-z]+\b[^>]*\bid=["']product-\d+["'][^>]*>/gi)) {
    const cls = m[0].match(/\bclass=["']([^"']*)["']/i)?.[1].split(/\s+/) ?? [];
    if (!cls.includes("type-product")) continue;
    if (cls.includes("outofstock")) return "gone";
    if (cls.includes("instock") || cls.includes("onbackorder")) return "live";
    return null;
  }
  return null;
}

function normPath(u: URL): string {
  return decodeURIComponent(u.pathname).replace(/\/+$/, "").toLowerCase() || "/";
}

/**
 * Did the shop send us somewhere that isn't this listing? Home page, a
 * parent path (category), or a search/collection page all count; a redirect
 * to another product-looking URL (a renamed slug) does not.
 */
export function redirectedAway(original: string, final: string): boolean {
  let a: URL, b: URL;
  try {
    a = new URL(original);
    b = new URL(final);
  } catch {
    return false;
  }
  const pa = normPath(a), pb = normPath(b);
  if (pa === pb) return false;
  if (pb === "/") return true;
  if (pa.startsWith(pb + "/")) return true; // up to a parent category
  return /\/(search|category|categories|collections?|shop|catalog|browse|archive)(\/[^/]*)?$/.test(pb) &&
    !/\/(products?|listing|item|l)\//.test(pb);
}

/**
 * Judge a shop's listing page from its HTTP status, final URL and HTML.
 * Only positive evidence marks it gone: 404/410, a redirect off the listing,
 * schema.org SoldOut/OutOfStock/Discontinued, WooCommerce outofstock (analytics
 * data or the product wrapper's class), or a
 * shop's own sold/reserved wording (per-shop rules only). Anything else,
 * blocks and errors included, is "unknown" and never shows the banner.
 */
export function classifyShopPage(
  status: number,
  originalUrl: string,
  finalUrl: string,
  html: string,
  rules: ShopRules = {},
): Verdict {
  if (status === 404 || status === 410) return { state: "gone", reason: "NOT_FOUND" };
  if (status === 403 || status === 429 || status === 503 || status >= 520) {
    return { state: "unknown", why: `HTTP ${status}`, blocked: true };
  }
  if (status < 200 || status >= 300) return { state: "unknown", why: `HTTP ${status}` };
  if (CHALLENGE.test(html.slice(0, 20_000))) {
    return { state: "unknown", why: "bot check page", blocked: true };
  }
  if (redirectedAway(originalUrl, finalUrl)) return { state: "gone", reason: "NOT_FOUND" };

  for (const re of rules.reservedText ?? []) {
    if (re.test(html)) return { state: "gone", reason: "RESERVED" };
  }
  for (const re of rules.soldText ?? []) {
    if (re.test(html)) return { state: "gone", reason: "SOLD_OUT" };
  }
  const av = schemaAvailability(html);
  if (av && SCHEMA_GONE.test(av)) return { state: "gone", reason: "SOLD_OUT" };
  if (av && SCHEMA_LIVE.test(av)) return { state: "live" };
  const woo = wooStockStatus(html) ?? wooProductClass(html);
  if (woo === "gone") return { state: "gone", reason: "SOLD_OUT" };
  if (woo === "live") return { state: "live" };
  for (const re of rules.liveText ?? []) {
    if (re.test(html)) return { state: "live" };
  }
  // Last generic resort: the shop put SOLD / RESERVED / ON HOLD in the page title.
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  // Only as a status tag at either end ("SOLD - ...", "... (Reserved)"): a
  // vintage "SOLD" sign is a perfectly good listing title.
  const tagged = (w: string) =>
    new RegExp(`^\\s*[([]?(${w})[)\\]]?\\s*[-–|:]|[-–|:(\\[]\\s*(${w})\\s*[)\\]]?\\s*$`, "i").test(title.trim());
  if (tagged("reserved|on hold")) return { state: "gone", reason: "RESERVED" };
  if (tagged("sold out|sold")) return { state: "gone", reason: "SOLD_OUT" };
  return { state: "unknown", why: av ? `availability "${av}"` : "no availability on the page" };
}

/**
 * An auction lot on a Shopify shop (RockPosters runs Webkul's auction app): tagged
 * wk_end_auction, handle starting "auction-". Shopify keeps an ended lot "available"
 * at its starting bid, so the product JSON can't say the auction is over; the shop's
 * live-auctions collection can (a lot is on it only while bidding is open).
 */
export function isAuctionLot(p: { handle?: string; tags?: string[] | string }): boolean {
  const tags = Array.isArray(p.tags) ? p.tags : (p.tags ?? "").split(",");
  return tags.some((t) => t.trim().toLowerCase() === "wk_end_auction") || /^auction-/i.test(p.handle ?? "");
}

/** Handles on a /collections/live-auctions/products.json answer, or null if it isn't one. */
export function liveLotHandles(status: number, body: unknown): Set<string> | null {
  const products = (body as { products?: { handle?: unknown }[] } | null)?.products;
  if (status !== 200 || !Array.isArray(products)) return null;
  return new Set(products.map((p) => String(p.handle ?? "")).filter(Boolean));
}

/** A lot the product JSON calls live is live only while it is on the live-auctions list. */
export function judgeAuctionLot(handle: string, live: Set<string> | null): Verdict {
  if (!live) return { state: "unknown", why: "live-auctions list unreadable" };
  return live.has(handle) ? { state: "live" } : { state: "gone", reason: "ENDED" };
}

/** Judge a Shopify /products/<handle>.js response ({ available: boolean }). */
export function classifyShopifyProduct(status: number, body: unknown): Verdict {
  if (status === 404) return { state: "gone", reason: "NOT_FOUND" };
  if (status !== 200) {
    return { state: "unknown", why: `HTTP ${status}`, blocked: status === 429 || status === 403 };
  }
  const av = (body as { available?: unknown } | null)?.available;
  if (av === true) return { state: "live" };
  if (av === false) return { state: "gone", reason: "SOLD_OUT" };
  return { state: "unknown", why: "no availability in product JSON" };
}

/** Does the page say it runs on Shopify? (theme assets or the storefront's own script) */
export function isShopifyPage(html: string): boolean {
  return /\/\/cdn\.shopify\.com\/|\bShopify\.(?:shop|theme)\s*=/.test(html);
}

export const SHOPIFY_UNAVAILABLE = "Shopify JSON says unavailable";

/**
 * Second opinion for a Shopify page that loaded but didn't state availability:
 * its /products/<handle>.js. Only a "true" settles it. "false" is reported for
 * a person to look at, and a 404 or refusal here says nothing, because the
 * listing's own page did load. Null means keep the page's verdict.
 */
export function classifyShopifySecondOpinion(status: number, body: unknown): Verdict | null {
  return shopifySecondOpinion(classifyShopifyProduct(status, body));
}

/** The same rule over an already-judged product JSON answer. */
export function shopifySecondOpinion(v: Verdict): Verdict | null {
  if (v.state === "live") return v;
  if (v.state === "gone" && v.reason === "SOLD_OUT") return { state: "unknown", why: SHOPIFY_UNAVAILABLE };
  return null;
}
