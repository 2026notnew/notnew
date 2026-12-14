/**
 * Niche forums and small sites that publish their for-sale sections as RSS
 * or Atom feeds. Plain data: to add a site, add an entry here and redeploy,
 * then add a "Forums & niche sites" saved search for its category on
 * Admin > Sources. Check it first with `npx tsx scripts/check-sources.ts`.
 *
 * Only list a site after checking, by hand, that:
 *   - the listings and the feed are public, with no login;
 *   - its robots.txt allows the feed (the adapter checks again on every run
 *     and skips anything robots.txt disallows);
 *   - its terms don't forbid automated access, bots or scraping.
 * Every request carries a generic user agent with no personal details, and
 * requests to one host are spaced by `minGapSeconds` or the site's own
 * Crawl-delay, whichever is longer. Each feed is read at most once per run.
 *
 * XenForo forums (most hobby forums) have a feed for each forum at
 * /forums/<slug>.<id>/index.rss, and one for the whole site at
 * /forums/-/index.rss; `forumNames` keeps only items posted in forums whose
 * name matches. phpBB forums have /feed/forum/<id>.
 */
import type { SourceSite } from "@prisma/client";

export type Feed = {
  url: string;
  /** Which saved searches read this feed: those with this category. */
  category: string; // a Category key
  /** For site-wide feeds: keep items from forums whose name matches. */
  forumNames?: RegExp;
};

export type FeedSite = {
  /** Short id, used in queue ids. Never change it once a site has run. */
  key: string;
  /** Shown on finds as "Seen on <name>". */
  name: string;
  /** Stored on finds. A site without its own value uses OTHER. */
  source: SourceSite;
  /** Where the site's robots.txt is read from. */
  home: string;
  /** ISO code of the country the listings are in (most are US). */
  country: string;
  feeds: Feed[];
  /**
   * The forum's own rules only allow old things (the HAMB's are pre-1965),
   * so a title needn't say how old the item is.
   */
  oldItemsOnly?: boolean;
  /** Seconds between requests to this host, at least (default 5). */
  minGapSeconds?: number;
  /** Set to false to stop reading the site without deleting its entry. */
  enabled?: boolean;
};

export const FEED_SITES: FeedSite[] = [
  {
    // The H.A.M.B. (Jalopy Journal). robots.txt sets no limits for general
    // crawlers. Cars For Sale is 1964 and older only; the Antiquities forum
    // is "pre-1965" only.
    key: "hamb",
    name: "The H.A.M.B.",
    source: "HAMB",
    home: "https://www.jalopyjournal.com",
    country: "US",
    oldItemsOnly: true,
    feeds: [
      { url: "https://www.jalopyjournal.com/forum/forums/cars-for-sale.7/index.rss", category: "AUTOMOTIVE" },
      { url: "https://www.jalopyjournal.com/forum/forums/parts-for-sale.47/index.rss", category: "AUTOMOTIVE" },
      { url: "https://www.jalopyjournal.com/forum/forums/the-antiquated-classifieds.48/index.rss", category: "AUTOMOTIVE" },
    ],
  },
  {
    // The Garage Journal. robots.txt sets no limits for general crawlers.
    // Its classifieds forum's id isn't known yet, so this reads the
    // site-wide feed and keeps posts from forums named like a for-sale
    // section. Swap in the forum's own index.rss once you know it.
    key: "garagejournal",
    name: "The Garage Journal",
    source: "GARAGE_JOURNAL",
    home: "https://www.garagejournal.com",
    country: "US",
    feeds: [
      {
        url: "https://www.garagejournal.com/forum/forums/-/index.rss",
        category: "GARAGE_TOOLS",
        forumNames: /for sale|classified|swap|marketplace|buy.?sell/i,
      },
    ],
  },
];

/** The site a URL belongs to, matched on host (www. ignored). */
export function feedSiteFor(url: string | null | undefined): FeedSite | null {
  const host = hostOf(url);
  if (!host) return null;
  return FEED_SITES.find((s) => hostOf(s.home) === host) ?? null;
}

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}
