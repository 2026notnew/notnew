/**
 * The four dynamic collections: pages whose finds are picked by what has been
 * happening lately, not by category. Pure config and ranking; the queries are
 * in collections-db.ts, the tests in scripts/collections.test.mjs.
 *
 * To swap one (say Price Drops for Trending Now once views are counted), change
 * its entry here and its case in collections-db.ts; the page, the categories
 * index block and the sitemap all read this list.
 */

export type CollectionBasis = "comments" | "votes" | "new" | "drops";

export type Collection = {
  slug: string; // /collections/<slug>, the one canonical address
  label: string; // card and page title
  blurb: string; // one line, shown on the card and under the heading
  meta: string; // meta description
  basis: CollectionBasis;
  /** Shown when the window held too little activity and newer finds were added. */
  thin: string;
};

export const COLLECTIONS: Collection[] = [
  {
    slug: "most-talked-about",
    label: "Most Talked About",
    blurb: "The finds people are discussing: most comments in the last 30 days.",
    meta: "The vintage and collectible finds with the most comments from the community in the last 30 days.",
    basis: "comments",
    thin: "Not many finds have drawn comments this month yet, so the newest finds fill out the list.",
  },
  {
    slug: "crowd-favorites",
    label: "Crowd Favorites",
    blurb: "The finds collectors are upvoting: most upvotes in the last 30 days.",
    meta: "The vintage and collectible finds that collectors have upvoted most in the last 30 days.",
    basis: "votes",
    thin: "Not many finds have collected upvotes this month yet, so the newest finds fill out the list.",
  },
  {
    slug: "just-in",
    label: "Just In",
    blurb: "The newest finds, straight from the queue.",
    meta: "The newest vintage and collectible finds added, still available, newest first.",
    basis: "new",
    thin: "",
  },
  {
    slug: "price-drops",
    label: "Price Drops",
    blurb: "Finds whose asking price just came down in the last 30 days.",
    meta: "Vintage and collectible finds whose asking price dropped in the last 30 days, most recent drop first.",
    basis: "drops",
    thin: "Few prices have dropped this month, so the newest finds fill out the list.",
  },
];

export const collectionBySlug = (slug: string) => COLLECTIONS.find((c) => c.slug === slug);
export const collectionPath = (c: { slug: string }) => `/collections/${c.slug}`;

/** Activity counts over this many days; older comments and votes do not count. */
export const WINDOW_DAYS = 30;
/** Most finds on a page. */
export const PAGE_LIMIT = 48;
/** Fewer ranked finds than this and the list is topped up with the newest. */
export const MIN_RANKED = 12;

export type Tally = { id: string; n: number; last: Date };

/** Most activity first; ties go to whichever had the latest activity, then to id so order is stable. */
export function rankTallies(tallies: Tally[]): string[] {
  return [...tallies]
    .filter((t) => t.n > 0)
    .sort((a, b) => b.n - a.n || b.last.getTime() - a.last.getTime() || (a.id < b.id ? -1 : 1))
    .map((t) => t.id);
}

/**
 * The ranked ids, topped up from `recent` (newest first, no repeats) when fewer
 * than MIN_RANKED have any activity. `thin` says a top-up happened, so the page
 * can say so instead of implying the padding was earned.
 */
export function withFallback(ranked: string[], recent: string[], limit = PAGE_LIMIT, min = MIN_RANKED): { ids: string[]; thin: boolean } {
  if (ranked.length >= min) return { ids: ranked.slice(0, limit), thin: false };
  const seen = new Set(ranked);
  const ids = [...ranked];
  for (const id of recent) {
    if (ids.length >= limit) break;
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return { ids, thin: true };
}
