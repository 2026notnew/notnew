/**
 * Pure helpers that pull a listing's main photo out of a shop's page or its
 * Shopify product JSON. No network, no database; scripts/import-finds.ts does
 * the fetching and scripts/listing-status.test.mjs tests these.
 */

/** Why a page gave no photo, for the importer's report. */
export type NoImageWhy = "blocked" | "holding page" | "gone" | "no image on page" | "no response";

const CHALLENGE =
  /<title>\s*(Just a moment|Attention Required|Access denied|Pardon Our Interruption)|cf-chl-|captcha-delivery|px-captcha|_Incapsula_|awswaf/i;

function abs(src: string, base: string): string | null {
  const s = src.replace(/&amp;/g, "&").trim();
  if (!s || s.startsWith("data:")) return null;
  try {
    return new URL(s.startsWith("//") ? `https:${s}` : s, base).href.replace(/^http:/, "https:");
  } catch {
    return null;
  }
}

/** The Shopify product JSON URL for a /products/<handle> page, or null. */
export function shopifyJsUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/^(.*\/products\/[^/.]+)(?:\.js|\.json)?\/?$/);
    return m ? `${u.origin}${m[1]}.js` : null;
  } catch {
    return null;
  }
}

/** The product handle in a Shopify /products/<handle> URL, lower-cased. */
export function shopifyHandle(url: string): string | null {
  try {
    const m = new URL(url).pathname.match(/\/products\/([^/.?]+)/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : null;
  } catch {
    return null;
  }
}

/** handle -> first photo, from one page of a Shopify /products.json catalog. */
export function shopifyCatalogImages(body: unknown, base: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [h, p] of shopifyCatalog(body, base)) if (p.image) out.set(h, p.image);
  return out;
}

/** handle -> first photo and the seller's description, from one /products.json page. */
export function shopifyCatalog(body: unknown, base: string): Map<string, { image: string | null; text: string | null }> {
  const out = new Map<string, { image: string | null; text: string | null }>();
  const products = (body as { products?: unknown })?.products;
  if (!Array.isArray(products)) return out;
  for (const p of products as { handle?: unknown; images?: { src?: unknown }[]; body_html?: unknown }[]) {
    if (typeof p.handle !== "string") continue;
    const src = Array.isArray(p.images) ? p.images[0]?.src : undefined;
    const image = typeof src === "string" ? abs(src, base) : null;
    const text = typeof p.body_html === "string" ? cleanSellerText(p.body_html) : null;
    out.set(p.handle.toLowerCase(), { image, text });
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", deg: "°", frac12: "½", times: "×" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Shop policy lines that say nothing about the object.
const BOILERPLATE =
  /\b(shipping|postage|delivery|returns?|refunds?|paypal|layby|lay-by|payment|invoice|customs|import (duty|duties|tax)|vat|gift ?wrap|contact us|please (email|contact|message|call)|in-store pick ?up|local pick ?up|we ship|worldwide|insured|tracked|subscribe|newsletter|cookies?)\b/i;

/** Smallest seller text worth handing a writer; below this it's usually just a title or a policy line. */
export const SELLER_TEXT_MIN = 120;
export const SELLER_TEXT_MAX = 3000;

/**
 * The seller's own words about the object, as plain text: tags gone, entities
 * decoded, shop-policy lines dropped. Null when what's left is too thin to help.
 */
export function cleanSellerText(html: string): string | null {
  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|iframe)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, " "),
  );
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((l) => l && !(l.length < 220 && BOILERPLATE.test(l)));
  const out = lines.join("\n").slice(0, SELLER_TEXT_MAX).trim();
  return out.length >= SELLER_TEXT_MIN ? out : null;
}

function metaContent(html: string, name: string): string | null {
  const m =
    html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)`, "i")) ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`, "i"));
  return m ? m[1] : null;
}

/** The seller's description on a listing page: JSON-LD Product, then og/meta description. */
export function sellerTextFromPage(html: string): string | null {
  let best: string | null = null;
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length) {
      const n = stack.pop();
      if (Array.isArray(n)) stack.push(...n);
      else if (n && typeof n === "object") {
        const o = n as Record<string, unknown>;
        if (o["@graph"]) stack.push(o["@graph"]);
        const types = asArray(o["@type"] as string | string[]).map(String);
        if (types.some((t) => /^(Individual)?Product$/i.test(t)) && typeof o.description === "string") {
          const t = cleanSellerText(o.description);
          if (t && (!best || t.length > best.length)) best = t;
        }
      }
    }
  }
  if (best) return best;
  for (const name of ["og:description", "description", "twitter:description"]) {
    const c = metaContent(html, name);
    const t = c ? cleanSellerText(c) : null;
    if (t) return t;
  }
  return null;
}

/** The description in a Shopify /products/<handle>.js body. */
export function shopifyText(body: unknown): string | null {
  const d = (body as { description?: unknown })?.description;
  return typeof d === "string" ? cleanSellerText(d) : null;
}

/** First photo in a Shopify /products/<handle>.js body. */
export function shopifyImage(body: unknown, base: string): string | null {
  const b = (body ?? {}) as { featured_image?: unknown; images?: unknown };
  const first =
    typeof b.featured_image === "string"
      ? b.featured_image
      : Array.isArray(b.images) && typeof b.images[0] === "string"
        ? b.images[0]
        : null;
  return first ? abs(first, base) : null;
}

export function ogImageOf(html: string, base: string): string | null {
  const m =
    html.match(/<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']+)/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image(?::secure_url)?["']/i);
  return m ? abs(m[1], base) : null;
}

function asArray<T>(x: T | T[] | null | undefined): T[] {
  return x == null ? [] : Array.isArray(x) ? x : [x];
}

/** First image of the first schema.org Product in the page's JSON-LD. */
export function jsonLdImage(html: string, base: string): string | null {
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
    const product = nodes.find((n) =>
      asArray(n["@type"] as string | string[]).some((t) => /^(Individual)?Product$/i.test(String(t))),
    );
    if (!product) continue;
    for (const img of asArray(product.image as unknown)) {
      const src =
        typeof img === "string"
          ? img
          : img && typeof img === "object"
            ? String((img as { url?: unknown; contentUrl?: unknown }).url ??
                (img as { contentUrl?: unknown }).contentUrl ?? "")
            : "";
      const u = src ? abs(src, base) : null;
      if (u) return u;
    }
  }
  return null;
}

/** The page's photo (og:image, then JSON-LD Product image), or why there isn't one. */
export function imageFromPage(
  status: number,
  html: string,
  base: string,
): { image: string } | { why: NoImageWhy } {
  if (status === 404 || status === 410) return { why: "gone" };
  if (status === 403 || status === 429 || status === 503 || status >= 520) return { why: "blocked" };
  if (CHALLENGE.test(html.slice(0, 30_000))) return { why: "blocked" };
  if (status < 200 || status >= 300) return { why: "no response" };
  const image = ogImageOf(html, base) ?? jsonLdImage(html, base);
  if (image) return { image };
  // A 202, or a near-empty page, is a "please wait" shell rather than the listing.
  return status === 202 || html.length < 4000 ? { why: "holding page" } : { why: "no image on page" };
}
