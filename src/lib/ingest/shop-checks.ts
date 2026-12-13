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
