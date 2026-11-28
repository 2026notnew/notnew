import type { Candidate, SearchParams, SourceAdapter } from "./types";
import {
  cleanTitle,
  isBlocked,
  parseLocation,
  parsePrice,
  parseRssItems,
} from "./listing-status";
import { noteSourceHealth } from "./health";

// Craigslist has no API, but every search publishes an RSS feed. That's a
// supported, public format — far more stable than scraping the HTML. It's
// regional, so each saved search needs a site subdomain (e.g. "sfbay").

export const craigslistAdapter: SourceAdapter = {
  source: "CRAIGSLIST",

  // No credentials needed; each search supplies its own region instead.
  isConfigured() {
    return true;
  },

  async search({
    query,
    minPrice,
    limit,
    region,
  }: SearchParams): Promise<Candidate[]> {
    if (!region) return []; // Craigslist searches must specify a site

    const site = region.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!site) return [];

    const url = new URL(`https://${site}.craigslist.org/search/sss`);
    url.searchParams.set("format", "rss");
    url.searchParams.set("query", query);
    if (minPrice > 0) url.searchParams.set("min_price", String(minPrice));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "NotNewBot/1.0 (+https://notnew.com)",
          Accept: "application/rss+xml, application/xml, text/xml",
        },
      });
      const xml = await res.text();
      // A block says nothing about the search: no results, and a note for
      // the "Craigslist: blocked" badge on Admin > Sources.
      if (isBlocked(res.status, xml)) {
        await noteSourceHealth("CRAIGSLIST", true, `HTTP ${res.status} on ${site} search`);
        return [];
      }
      if (!res.ok) return [];
      await noteSourceHealth("CRAIGSLIST", false);

      return parseRssItems(xml)
        .slice(0, Math.min(limit, 50))
        .map(({ link, title, image }) => {
          const price = parsePrice(title);
          return {
            externalId: link,
            url: link,
            title: cleanTitle(title) || title,
            price,
            location: parseLocation(title),
            country: "US",
            imageUrl: image,
            sourceImages: image ? [image] : [],
          };
        })
        .filter((c) => c.price === null || c.price >= minPrice);
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  },
};
