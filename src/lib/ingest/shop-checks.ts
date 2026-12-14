import type { SourceSite } from "@prisma/client";
import type { ShopRules } from "./listing-status";

/**
 * Per-shop extras for the listing check. Everything not listed here (and
 * OTHER) uses the generic rules in classifyShopPage alone. Add an entry only
 * after seeing a real sold/reserved page from that shop.
 */
export const SHOP_CHECKS: Partial<Record<SourceSite, ShopRules & { shopify?: boolean }>> = {
  // Shopify stores: /products/<handle>.js says { available: true|false }.
  POSTERPLUS: { shopify: true },
  ANALOGSHIFT: { shopify: true },
};

/**
 * The same, for independent shops (source OTHER), keyed by host without "www.".
 * Each entry from real pages of that shop, noted with what was seen.
 */
export const HOST_CHECKS: Record<string, ShopRules> = {
  // 2026-12-14: listings show an "Add to basket" button and no schema.org
  // availability; a removed product code answers 404.
  "ffordes.com": { liveText: [/class="[^"]*\badd_to_basket\b/] },
};

export function shopRulesFor(sourceSite: SourceSite, url: string): ShopRules & { shopify?: boolean } {
  const own = SHOP_CHECKS[sourceSite];
  if (own) return own;
  try {
    return HOST_CHECKS[new URL(url).hostname.replace(/^www\./, "")] ?? {};
  } catch {
    return {};
  }
}

/** The Shopify product JSON URL for a /products/<handle> page, or null. */
export function shopifyProductJs(url: string): string | null {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/^(.*\/products\/[^/]+?)(?:\.js|\.json)?\/?$/);
    return m ? `${u.origin}${m[1]}.js` : null;
  } catch {
    return null;
  }
}
