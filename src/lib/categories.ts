import type { Category, SourceSite } from "@prisma/client";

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
    value: "CURIOSITIES",
    slug: "curiosities",
    label: "Curiosities",
    blurb: "Odd, wonderful things that don't fit anywhere else yet.",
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
    value: "POSTERS",
    slug: "posters",
    label: "Posters",
    blurb: "Rock, advertising, film and travel posters, and the odd broadside.",
  },
  {
    value: "PETROLIANA",
    slug: "petroliana",
    label: "Petroliana",
    blurb: "Gas station signs, pumps, oil cans, and garage advertising.",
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
  LOVEANTIQUES: "LoveAntiques",
  SELLINGANTIQUES: "Sellingantiques",
  PAMONO: "Pamono",
  METROPOLIS: "Metropolis Collectibles",
  POSTERPLUS: "Posterplus",
  DUSTYGROOVE: "Dusty Groove",
  ANALOGSHIFT: "Analog:Shift",
  VINTAGEANDRARE: "Vintage & Rare",
  RAPTIS: "Raptis Rare Books",
  JAPANCAMERAHUNTER: "Japan Camera Hunter",
};

/** Label for where a find came from: an OTHER find shows its shop's own name. */
export function sourceLabel(site: SourceSite, sourceName?: string | null): string {
  return site === "OTHER" && sourceName ? sourceName : SOURCE_LABELS[site];
}
