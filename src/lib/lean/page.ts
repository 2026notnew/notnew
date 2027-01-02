/**
 * Reads shops' listing pages, sitemaps, feeds and product pages into plain
 * candidates. Pure: scripts/lean-finds.ts does the fetching.
 */
import { decode, schemaAvailability } from "../ingest/listing-status";
import { cleanSellerText, jsonLdImage, ogImageOf, sellerTextFromPage } from "../ingest/page-images";
import { parsePrice } from "../money";

export type Candidate = {
  url: string;
  title: string;
  amount: number | null;
  currency: string;
  imageUrl: string | null;
  sellerText: string | null;
  /** What the shop files it under, a hint for the category pick. */
  shopCategory: string | null;
};

const ENTITY: Record<string, string> = { nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", eacute: "é", uuml: "ü", ouml: "ö", auml: "ä", frac12: "½", hellip: "…", apos: "'", deg: "°" };

export function plainTitle(raw: string): string {
  const named = (s: string) => s.replace(/&([a-z]+\d*);/gi, (m, e: string) => ENTITY[e.toLowerCase()] ?? m);
  // Twice: some shops escape an already escaped title ("&amp;#8217;").
  return decode(named(decode(named(raw.replace(/<[^>]*>/g, " ")))))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** Absolute links on a listing page whose URL matches `link`, in page order, same shop only. */
export function listingLinks(html: string, base: string, link: RegExp, skip?: RegExp): string[] {
  const host = (u: URL) => u.hostname.replace(/^www\./i, "").toLowerCase();
  const home = new URL(base);
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']\s*([^"'#]+)/gi)) {
    let u: URL;
    try {
      u = new URL(m[1].replace(/&amp;/g, "&").trim(), home);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || host(u) !== host(home)) continue;
    u.protocol = "https:";
    u.hash = "";
    if (link.test(u.href) && !skip?.test(u.href)) out.add(u.href);
  }
  return [...out];
}

/**
 * Listing pages where plain links aren't enough: `card` matches one item and
 * names its `url`, and its `price` when the item's own page doesn't show one.
 */
export function listingCards(html: string, base: string, card: RegExp): { url: string; price: string | null }[] {
  const out = new Map<string, string | null>();
  for (const m of html.matchAll(card)) {
    const href = m.groups?.url;
    if (!href) continue;
    try {
      const u = new URL(decode(href), base);
      u.protocol = "https:";
      out.set(u.href, m.groups?.price ?? null);
    } catch {
      continue;
    }
  }
  return [...out].map(([url, price]) => ({ url, price }));
}

/** Entries of a sitemap, newest lastmod first; without dates the file's own order is kept reversed (shops append). */
export function sitemapUrls(xml: string): { url: string; lastmod: number }[] {
  const all = [...xml.matchAll(/<(?:url|sitemap)>([\s\S]*?)<\/(?:url|sitemap)>/gi)].flatMap((m) => {
    const loc = m[1].match(/<loc>\s*([\s\S]*?)\s*<\/loc>/i);
    if (!loc) return [];
    return [{ url: decode(loc[1]), lastmod: Date.parse(m[1].match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/i)?.[1] ?? "") || 0 }];
  });
  return all.reverse().sort((a, b) => b.lastmod - a.lastmod);
}

type Node = Record<string, unknown>;
const arr = (x: unknown): unknown[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

/** The page's schema.org Product, else the first thing on it with a price (booksellers mark up a Book). */
function productNode(html: string): Node | null {
  let priced: Node | null = null;
  for (const m of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      // Raw line breaks inside strings are invalid JSON but common in shop templates.
      data = JSON.parse(m[1].trim().replace(/[\u0000-\u001f]+/g, " "));
    } catch {
      continue;
    }
    const queue = arr(data);
    while (queue.length) {
      const n = queue.shift() as Node;
      if (!n || typeof n !== "object") continue;
      if (arr(n["@type"]).some((t) => /^(https?:\/\/schema\.org\/)?(Individual)?Product$/i.test(String(t)))) return n;
      if (n.offers && n.name) priced ??= n;
      queue.push(...arr(n["@graph"]), ...arr(n.mainEntity));
    }
  }
  return priced;
}

function attr(html: string, key: "itemprop" | "property" | "name", name: string): string | null {
  const a = html.match(new RegExp(`<[a-z]+[^>]*\\b${key}=["']${name}["'][^>]*\\bcontent=["']([^"']+)`, "i"));
  if (a) return a[1];
  return html.match(new RegExp(`<[a-z]+[^>]*\\bcontent=["']([^"']+)["'][^>]*\\b${key}=["']${name}["']`, "i"))?.[1] ?? null;
}

/** "1,250.00", 1250, "£475": amount and currency, else null. */
function money(raw: unknown, currency: string): { amount: number; currency: string } | null {
  const text = typeof raw === "string" && /^\d+\.\d{3,}$/.test(raw.trim()) ? Number(raw) : raw;
  const p = parsePrice(text, currency);
  return p ? { amount: p.amount, currency: p.currency } : null;
}

/** Title, price, photo and the seller's text from a shop's product page. */
export function readProductPage(
  html: string,
  url: string,
  shop: { currency: string; price?: RegExp; listedPrice?: string | null; title?: RegExp; photo?: RegExp },
): { item: Candidate; gone: boolean } | null {
  const node = productNode(html);
  const offers = arr(node?.offers).flatMap((o) => [o as Node, ...(arr((o as Node)?.offers) as Node[])]).filter((o) => o && typeof o === "object");
  const spec = offers.flatMap((o) => arr(o.priceSpecification) as Node[]).find((s) => s?.price != null);
  const offer = offers.find((o) => o.price != null || o.lowPrice != null) ?? spec;
  const cur = (x: unknown) => (typeof x === "string" && /^[A-Za-z]{3}$/.test(x.trim()) ? x.trim().toUpperCase() : null);
  const micro = html.match(/itemprop=["'](?:low)?price["'][^>]*>\s*([^<]{1,40})</i)?.[1];
  const currency =
    cur(offer?.priceCurrency) ?? cur(attr(html, "itemprop", "priceCurrency")) ?? cur(attr(html, "property", "(?:product|og):price:currency")) ?? shop.currency;
  // The shop's own pattern wins: it is only set where the page's markup is wrong or missing.
  const price = shop.listedPrice
    ? money(shop.listedPrice, shop.currency)
    : shop.price
    ? money(html.match(shop.price)?.[1], shop.currency)
    : (money(offer?.price ?? offer?.lowPrice, currency) ??
      money(attr(html, "itemprop", "price"), currency) ??
      money(attr(html, "property", "(?:product|og):price:amount"), currency) ??
      money(micro && decode(micro), currency));
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const rawTitle =
    (shop.title && html.match(shop.title)?.[1]) || (typeof node?.name === "string" && node.name) || attr(html, "property", "og:title") || h1 || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  const title = plainTitle(rawTitle);
  if (title.length < 4) return null;
  const microImage = html.match(/<img[^>]*itemprop=["']image["'][^>]*src=["']([^"']+)/i)?.[1];
  let imageUrl = jsonLdImage(html, url) ?? ogImageOf(html, url) ?? (microImage ? new URL(decode(microImage), url).href : null);
  const own = shop.photo ? html.match(shop.photo)?.[1] : undefined;
  if (own) imageUrl = new URL(decode(own), url).href;
  const availability = schemaAvailability(html) ?? "";
  const gone =
    /^(SoldOut|OutOfStock|Discontinued|Reserved)$/i.test(availability) ||
    /"stock_?status"\s*:\s*"outofstock"|<p class=["']stock out-of-stock/i.test(html);
  return {
    item: {
      url,
      title,
      amount: price?.amount ?? null,
      currency: price?.currency ?? currency,
      imageUrl,
      sellerText: (typeof node?.description === "string" && cleanSellerText(node.description)) || sellerTextFromPage(html),
      shopCategory: typeof node?.category === "string" ? plainTitle(node.category) : null,
    },
    gone,
  };
}

export type WooProduct = {
  name?: string;
  permalink?: string;
  is_in_stock?: boolean;
  is_purchasable?: boolean;
  description?: string;
  short_description?: string;
  prices?: { price?: string; currency_code?: string; currency_minor_unit?: number };
  images?: { src?: string }[];
  categories?: { name?: string }[];
};

/** One product from WooCommerce's public store feed; null when sold or unpriced. */
export function wooCandidate(p: WooProduct): Candidate | null {
  if (!p.permalink || !p.name || p.is_in_stock === false || p.is_purchasable === false) return null;
  const minor = p.prices?.currency_minor_unit ?? 2;
  const amount = Number(p.prices?.price) / 10 ** minor;
  return {
    url: p.permalink,
    title: plainTitle(p.name),
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    currency: (p.prices?.currency_code ?? "USD").toUpperCase(),
    imageUrl: p.images?.[0]?.src ?? null,
    sellerText: cleanSellerText(`${p.short_description ?? ""}<br>${p.description ?? ""}`),
    shopCategory: (p.categories ?? []).map((c) => plainTitle(c.name ?? "")).filter(Boolean).slice(0, 4).join(", ") || null,
  };
}

/** Links in an RSS or Atom feed, in feed order. */
export function feedLinks(xml: string): string[] {
  return [...xml.matchAll(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi)].flatMap((m) => {
    const l = m[0].match(/<link>\s*([\s\S]*?)\s*<\/link>/i)?.[1] ?? m[0].match(/<link[^>]+href=["']([^"']+)/i)?.[1];
    return l ? [decode(l)] : [];
  });
}
