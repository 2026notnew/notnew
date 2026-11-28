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
