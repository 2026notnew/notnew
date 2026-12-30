import { SITE_DOMAIN } from "@/lib/site";

/** The public origin, for canonicals, sitemaps and structured data. NEXT_PUBLIC_SITE_URL wins; until the domain is secured it falls back to SITE_DOMAIN. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || `https://${SITE_DOMAIN}`).replace(/\/+$/, "");

/** A meta description: the text's first ~155 characters, cut at a word, single-spaced. */
export function metaDescription(text: string, max = 155): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** JSON-LD for a <script> tag. "<" is escaped so a title can never close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const CONDITION_URL: Record<string, string> = {
  NOS: "https://schema.org/NewCondition",
  NEW_OPEN_BOX: "https://schema.org/NewCondition",
  USED_EXCELLENT: "https://schema.org/UsedCondition",
  USED_GOOD: "https://schema.org/UsedCondition",
  USED_FAIR: "https://schema.org/UsedCondition",
  FOR_PARTS: "https://schema.org/DamagedCondition",
};

type ProductInput = {
  url: string; // absolute canonical address
  title: string;
  description: string;
  images: string[];
  priceAmount: number | null;
  priceCurrency: string | null;
  condition: string;
  available: boolean;
  sellerName: string;
  /** A member's own item: the seller is a person, not a shop, and all its photos count (up to 10). */
  member?: boolean;
};

/**
 * Product markup. The offer is left out when there is no real price (a missing
 * one, or a price-on-application placeholder): a made-up number would be worse
 * than none. The seller is the shop the item is listed with, since we do not sell it; for a
 * member's own item it is the member's public username.
 */
export function productLd(p: ProductInput) {
  const priced = p.priceAmount != null && p.priceAmount > 0 && p.priceAmount < 10_000_000;
  const cond = CONDITION_URL[p.condition];
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.title,
    description: metaDescription(p.description, 500),
    url: p.url,
    ...(p.images.length ? { image: p.images.slice(0, p.member ? 10 : 4) } : {}),
    ...(priced
      ? {
          offers: {
            "@type": "Offer",
            url: p.url,
            price: Number(p.priceAmount!.toFixed(2)),
            priceCurrency: p.priceCurrency || "USD",
            availability: p.available ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
            ...(cond ? { itemCondition: cond } : {}),
            seller: { "@type": p.member ? "Person" : "Organization", name: p.sellerName },
          },
        }
      : {}),
  };
}

export function breadcrumbLd(crumbs: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
  };
}
