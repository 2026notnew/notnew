import type { Category, SourceSite } from "@prisma/client";
import { feedSiteFor, hostOf } from "@/lib/sourcing/feeds";

// Keep this list alphabetical by label — it drives nav, the categories index,
// the submit dropdown, and find cards, so order here is order everywhere.
export const CATEGORIES: {
  value: Category;
  slug: string;
  label: string;
  blurb: string;
}[] = [
  {
    value: "AUTOMOTIVE",
    slug: "automotive",
    label: "Automotive",
    blurb: "Hot rods, classics, parts, and project cars.",
  },
  {
    value: "GARAGE_TOOLS",
    slug: "garage-tools",
    label: "Garage & Tools",
    blurb: "Vintage tools, workshop equipment, and shop ephemera.",
  },
  {
    value: "MID_CENTURY_MODERN",
    slug: "mid-century-modern",
    label: "Mid-Century Modern",
    blurb: "Furniture, lighting, and design from the mid-century era.",
  },
  {
    value: "MOTORCYCLES",
    slug: "motorcycles",
    label: "Motorcycles",
    blurb: "Vintage bikes, parts, and two-wheeled curiosities.",
  },
  {
    value: "MUSIC",
    slug: "music",
    label: "Music",
    blurb: "Guitars, amps, drums, vintage hi-fi, and records.",
  },
  {
    value: "PETROLIANA",
    slug: "petroliana",
    label: "Petroliana",
    blurb: "Gas station signs, pumps, oil cans, and garage advertising.",
  },
  {
    value: "ROCK_POSTERS",
    slug: "rock-posters",
    label: "Rock Posters",
    blurb: "Concert posters, handbills, and music memorabilia.",
  },
  {
    value: "WATCHES",
    slug: "watches",
    label: "Watches",
    blurb: "Vintage and collectible timepieces.",
  },
];

export const CATEGORY_BY_SLUG = new Map(CATEGORIES.map((c) => [c.slug, c]));
export const CATEGORY_BY_VALUE = new Map(CATEGORIES.map((c) => [c.value, c]));

export const SOURCE_LABELS: Record<SourceSite, string> = {
  EBAY: "eBay",
  ETSY: "Etsy",
  CRAIGSLIST: "Craigslist",
  FACEBOOK: "Facebook",
  HAMB: "The HAMB",
  GARAGE_JOURNAL: "Garage Journal",
  OTHER: "Other",
  REVERB: "Reverb",
  GSA_AUCTIONS: "GSA Auctions",
  FORUMS: "Forums & niche sites",
};

/** Sources a find can name (not FORUMS, which only groups saved searches). */
export const FIND_SOURCE_OPTIONS = Object.entries(SOURCE_LABELS).filter(
  ([v]) => v !== "FORUMS",
) as [SourceSite, string][];

/** Sources the daily queue can search, for Admin > Sources. */
export const SEARCH_SOURCES: SourceSite[] = [
  "EBAY",
  "ETSY",
  "REVERB",
  "CRAIGSLIST",
  "GSA_AUCTIONS",
  "FORUMS",
];

/**
 * Where a find was seen, for "Seen on …": the source's name, or for "Other"
 * the niche site's own name (src/lib/sourcing/feeds.ts) or its web address.
 */
export function sourceLabel(site: SourceSite, url?: string | null): string {
  if (site !== "OTHER" && site !== "FORUMS") return SOURCE_LABELS[site];
  return feedSiteFor(url)?.name ?? hostOf(url) ?? SOURCE_LABELS[site];
}
