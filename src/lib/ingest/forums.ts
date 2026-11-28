import type { Candidate, SearchParams, SourceAdapter } from "./types";
import { FEED_SITES, type Feed, type FeedSite } from "../sourcing/feeds";
import { askingPrice, matchesQuery, parseFeed, type FeedItem } from "./feed-parse";
import { ALLOW_ALL, BOT_USER_AGENT, DENY_ALL, parseRobots, robotsAllows, type Robots } from "./robots";

// Niche forums and small sites, read from their public RSS or Atom feeds
// (configured in src/lib/sourcing/feeds.ts). Polite by construction: robots.txt
// is read before anything else on a host and obeyed, requests to one host go
// one at a time with a gap of at least 5 seconds (longer if the site's
// Crawl-delay says so), and each feed is read once per run however many
// saved searches use it.

const TIMEOUT_MS = 10_000;
const CACHE_MS = 15 * 60_000;

const robotsCache = new Map<string, { at: number; robots: Robots; unreachable: boolean }>();
const feedCache = new Map<string, { at: number; items: Promise<FeedItem[]> }>();
const nextSlot = new Map<string, number>(); // host → earliest time of the next request

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function politeFetch(url: string, site: FeedSite, robots: Robots): Promise<Response | null> {
  const host = new URL(url).host;
  const gapMs = 1000 * Math.max(site.minGapSeconds ?? 5, robots.crawlDelay ?? 0);
  const wait = (nextSlot.get(host) ?? 0) - Date.now();
  nextSlot.set(host, Math.max(Date.now(), nextSlot.get(host) ?? 0) + gapMs);
  if (wait > 0) await sleep(wait);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": BOT_USER_AGENT,
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      },
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The site's robots.txt for us. Unreachable counts as "keep out". */
export async function robotsFor(site: FeedSite): Promise<{ robots: Robots; unreachable: boolean }> {
  const origin = new URL(site.home).origin;
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;

  const res = await politeFetch(`${origin}/robots.txt`, site, ALLOW_ALL);
  let robots = DENY_ALL;
  let unreachable = true; // no answer or server trouble: try again next run
  if (res && (res.ok || (res.status >= 400 && res.status < 500))) {
    unreachable = false;
    robots = res.ok ? parseRobots(await res.text()) : ALLOW_ALL; // 4xx: no robots.txt
  }
  const entry = { at: Date.now(), robots, unreachable };
  robotsCache.set(origin, entry);
  return entry;
}

export type FeedRead =
  | { ok: true; items: FeedItem[] }
  | {
      ok: false;
      why: "robots.txt disallows it" | "robots.txt unreachable" | "unreachable" | `HTTP ${number}`;
    };

/** Reads one feed, obeying robots.txt. Used by the adapter and the checker. */
export async function readFeed(site: FeedSite, feed: Feed): Promise<FeedRead> {
  const { robots, unreachable } = await robotsFor(site);
  if (unreachable) return { ok: false, why: "robots.txt unreachable" };
  const u = new URL(feed.url);
  if (!robotsAllows(robots, u.pathname + u.search)) return { ok: false, why: "robots.txt disallows it" };
  const res = await politeFetch(feed.url, site, robots);
  if (!res) return { ok: false, why: "unreachable" };
  if (!res.ok) return { ok: false, why: `HTTP ${res.status}` };
  let items = parseFeed(await res.text(), feed.url);
  if (feed.forumNames) items = items.filter((i) => i.forum && feed.forumNames!.test(i.forum));
  return { ok: true, items };
}

function cachedItems(site: FeedSite, feed: Feed): Promise<FeedItem[]> {
  const hit = feedCache.get(feed.url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.items;
  const items = readFeed(site, feed).then((r) => (r.ok ? r.items : []));
  feedCache.set(feed.url, { at: Date.now(), items });
  return items;
}

/** One forum post as a queue candidate. Pure; exported for tests. */
export function feedCandidate(site: FeedSite, item: FeedItem): Candidate {
  const [hero, ...rest] = item.images;
  return {
    externalId: `${site.key}:${item.id}`,
    url: item.link,
    title: item.title.replace(/\s+/g, " ").trim(),
    price: askingPrice(item.title, item.text),
    location: null,
    country: site.country,
    imageUrl: hero ?? null,
    sourceImages: rest.slice(0, 11),
    listedAt: item.publishedAt,
    seller: item.author ? `${site.key}:${item.author}` : null,
    source: site.source,
    oldItemsOnly: site.oldItemsOnly ?? false,
  };
}

export const forumsAdapter: SourceAdapter = {
  source: "FORUMS",

  isConfigured() {
    return FEED_SITES.some((s) => s.enabled !== false && s.feeds.length > 0);
  },

  async search({ query, minPrice, limit, category, abroad }: SearchParams): Promise<Candidate[]> {
    if (abroad) return []; // each site's own country decides US or abroad
    const out: Candidate[] = [];
    for (const site of FEED_SITES) {
      if (site.enabled === false) continue;
      for (const feed of site.feeds) {
        if (category && feed.category !== category) continue;
        for (const item of await cachedItems(site, feed)) {
          if (!matchesQuery(`${item.title} ${item.text}`, query)) continue;
          const c = feedCandidate(site, item);
          if (c.price !== null && c.price < minPrice) continue;
          out.push(c);
        }
      }
    }
    return out.slice(0, Math.max(limit, 200));
  },
};
