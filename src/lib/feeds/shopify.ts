/**
 * Shopify /products.json -> inbox items for scripts/import-finds.ts. Pure.
 */
import { isAuctionLot } from "../ingest/listing-status";

export type ShopifyProduct = {
  handle?: string;
  title?: string;
  product_type?: string;
  vendor?: string;
  published_at?: string | null;
  tags?: string[] | string;
  created_at?: string;
  variants?: { price?: string; available?: boolean }[];
  images?: { src?: string }[];
};

export type FeedShop = {
  name: string;
  host: string; // e.g. "retrospekt.com"
  currency: string; // shop's price currency
  maxNewPerNight?: number;
  maxPages?: number;
  minPriceUsd?: number;
  category?: string; // the shop's default Category key for its finds
  skipTitle?: string; // a regular expression for titles the site doesn't take
};

export type InboxItem = {
  url: string;
  title: string;
  price: string | null;
  shop: string;
  imageUrl: string | null;
  note: string | null;
  category: string | null;
};

export function productUrl(shop: FeedShop, handle: string): string {
  return `https://${shop.host}/products/${handle}`;
}

/**
 * One product as an inbox item, or why it's left out: sold out, no photo,
 * under the minimum price, or a title the shop's skipTitle rules out.
 */
export function productToItem(
  p: ShopifyProduct,
  shop: FeedShop,
  usdPer: Record<string, number>,
  /** Handles on the shop's live-auctions list; null when it couldn't be read. An auction lot not on it has closed. */
  liveLots: Set<string> | null = null,
): { item: InboxItem } | { skip: "unavailable" | "no image" | "too cheap" | "incomplete" | "excluded" | "auction ended" } {
  if (!p.handle || !p.title) return { skip: "incomplete" };
  if (shop.skipTitle && new RegExp(shop.skipTitle, "i").test(p.title)) return { skip: "excluded" };
  if (isAuctionLot(p) && !liveLots?.has(p.handle)) return { skip: "auction ended" };
  const variants = p.variants ?? [];
  const live = variants.filter((v) => v.available !== false);
  if (!live.length) return { skip: "unavailable" };
  const src = p.images?.[0]?.src;
  if (!src) return { skip: "no image" };
  const amount = Math.min(...live.map((v) => Number(v.price)).filter((n) => Number.isFinite(n) && n > 0));
  const rate = usdPer[shop.currency.toUpperCase()] ?? (shop.currency.toUpperCase() === "USD" ? 1 : null);
  if (Number.isFinite(amount) && rate !== null && amount * rate < (shop.minPriceUsd ?? 100)) return { skip: "too cheap" };
  const note = [p.product_type, p.vendor].filter((x) => x && x.trim()).join(" · ") || null;
  return {
    item: {
      url: productUrl(shop, p.handle),
      title: p.title.trim().slice(0, 300),
      price: Number.isFinite(amount) ? `${amount.toFixed(2)} ${shop.currency.toUpperCase()}` : null,
      shop: shop.name,
      imageUrl: src.startsWith("//") ? `https:${src}` : src,
      note,
      category: shop.category ?? null,
    },
  };
}

/** Newest first, by publish date then creation date. */
export function newestFirst(products: ShopifyProduct[]): ShopifyProduct[] {
  const t = (p: ShopifyProduct) => Date.parse(p.published_at ?? p.created_at ?? "") || 0;
  return [...products].sort((a, b) => t(b) - t(a));
}

/**
 * Created within maxAgeDays of now. Not published_at: shops republish old stock,
 * which bumps that date without the item being new.
 */
export function isRecent(p: ShopifyProduct, now: Date, maxAgeDays: number): boolean {
  const t = Date.parse(p.created_at ?? p.published_at ?? "");
  return Number.isFinite(t) && now.getTime() - t <= maxAgeDays * 864e5;
}

/**
 * Same listing, same key: host without www + path, lower case, no trailing
 * slash. A Shopify product reached through a collection
 * (/collections/x/products/h) keys as /products/h.
 */
export function externalIdOf(url: string): string {
  const u = new URL(url);
  const path = (decodeURIComponent(u.pathname).replace(/\/+$/, "") || "/").replace(/^\/collections\/[^/]+(?=\/products\/)/, "");
  return `${u.hostname.replace(/^www\./, "").toLowerCase()}${path.toLowerCase()}`;
}

/** A response that means "back off": rate limit, forbidden, unavailable, or a bot challenge page. */
export function isBlock(status: number, body: string): boolean {
  if ([403, 429, 430, 503].includes(status) || status >= 520) return true;
  return status === 200 && /cf-chl|challenge-platform|captcha/i.test(body.slice(0, 4000)) && !body.trimStart().startsWith("{");
}

/** Retry-After in ms (seconds or HTTP date), clamped; default when absent or unreadable. */
export function retryAfterMs(header: string | null, now: Date, dflt: number, max: number): number {
  if (!header) return dflt;
  const s = Number(header);
  const ms = Number.isFinite(s) ? s * 1000 : Date.parse(header) - now.getTime();
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, max) : dflt;
}

/** Which marketplace feeds can run: each needs all its env keys set. */
export function marketplaceStatus(
  cfg: Record<string, { needs: string[]; what: string }>,
  env: Record<string, string | undefined>,
): { name: string; ready: boolean; missing: string[]; what: string }[] {
  return Object.entries(cfg).map(([name, m]) => {
    const missing = m.needs.filter((k) => !env[k]?.trim());
    return { name, ready: missing.length === 0, missing, what: m.what };
  });
}
