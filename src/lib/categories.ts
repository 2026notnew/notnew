import type { SourceSite } from "@prisma/client";
import { feedSiteFor, hostOf } from "@/lib/sourcing/feeds";

export type CategoryRow = {
  key: string;
  slug: string;
  label: string;
  blurb: string;
  parentKey: string | null;
  theme: string | null;
  sortOrder: number;
};

/** One entry in a category <select>: label is the full path, e.g. "Posters › Rock". */
export type CategoryOption = { key: string; label: string };

/** The default category, and the feeder new categories are suggested from. */
export const DEFAULT_CATEGORY = "CURIOSITIES";

/** Depth-first, label order within each level. Pure, so tests and the client can use it. */
export function orderTree<T extends { key: string; label: string; parentKey: string | null }>(rows: T[]): T[] {
  const kids = new Map<string | null, T[]>();
  for (const r of rows) kids.set(r.parentKey, [...(kids.get(r.parentKey) ?? []), r]);
  const out: T[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null) => {
    for (const r of (kids.get(parent) ?? []).sort((x, y) => x.label.localeCompare(y.label))) {
      if (seen.has(r.key)) continue;
      seen.add(r.key);
      out.push(r);
      walk(r.key);
    }
  };
  walk(null);
  return out;
}

/** A category and everything nested under it. */
export function descendantKeys(all: { key: string; parentKey: string | null }[], key: string): string[] {
  const out = [key];
  for (let i = 0; i < out.length; i++) for (const c of all) if (c.parentKey === out[i]) out.push(c.key);
  return out;
}

/** "Posters › Rock" */
export function pathLabel(all: CategoryRow[], key: string): string {
  const byKey = new Map(all.map((c) => [c.key, c]));
  const parts: string[] = [];
  for (let c = byKey.get(key); c && parts.length < 10; c = c.parentKey ? byKey.get(c.parentKey) : undefined) {
    parts.unshift(c.label);
  }
  return parts.join(" › ") || key;
}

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
  REVERB: "Reverb",
  GSA_AUCTIONS: "GSA Auctions",
  FORUMS: "Forums & niche sites",
  MEMBER: "Listed by a member",
};

/** Sources a shared find can name (not FORUMS, which only groups saved searches, nor MEMBER, which is set by listing an item). */
export const FIND_SOURCE_OPTIONS = Object.entries(SOURCE_LABELS).filter(
  ([v]) => v !== "FORUMS" && v !== "MEMBER",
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
 * Where a find was seen, for "Seen on …": the source's name; for "Other" and
 * "Forums" the shop's own name when known, else the niche site's name
 * (src/lib/sourcing/feeds.ts), else its web address.
 */
export function sourceLabel(site: SourceSite, sourceName?: string | null, url?: string | null): string {
  if (site !== "OTHER" && site !== "FORUMS") return SOURCE_LABELS[site];
  return sourceName || feedSiteFor(url)?.name || hostOf(url) || SOURCE_LABELS[site];
}

/** A category's page path through its ancestors: /categories/musical-instruments/guitars/gibson. */
export function categoryPath(all: { key: string; slug: string; parentKey: string | null }[], key: string): string {
  const slugs: string[] = [];
  for (let k: string | null = key, n = 0; k && n < 6; n++) {
    const c = all.find((x) => x.key === k);
    if (!c) break;
    slugs.unshift(c.slug);
    k = c.parentKey;
  }
  return `/categories/${slugs.join("/")}`;
}

/** The category's ancestors, top first (not including itself). */
export function ancestorsOf<T extends { key: string; parentKey: string | null }>(all: T[], key: string): T[] {
  const out: T[] = [];
  let k = all.find((c) => c.key === key)?.parentKey ?? null;
  for (let n = 0; k && n < 6; n++) {
    const c = all.find((x) => x.key === k);
    if (!c) break;
    out.unshift(c);
    k = c.parentKey;
  }
  return out;
}

/** Category pages go three levels deep: /categories/a/b/c. */
export const MAX_DEPTH = 3;

/** Whether `key` (and everything under it) fits under `parentKey` without passing MAX_DEPTH. */
export function fitsUnder(all: { key: string; parentKey: string | null }[], key: string | null, parentKey: string | null): boolean {
  if (!parentKey) return true;
  const parentLevel = ancestorsOf(all, parentKey).length + 1;
  const height = (k: string | null): number => (k ? 1 + Math.max(0, ...all.filter((c) => c.parentKey === k).map((c) => height(c.key))) : 1);
  return parentLevel + height(key) <= MAX_DEPTH;
}

/**
 * The category buttons under a page's title. A category with children of its own
 * shows "All <this>" and its children. A leaf (only filters left) shows none: the
 * breadcrumbs above the title are the way back up.
 */
export function categoryButtons<T extends { key: string; parentKey: string | null }>(all: T[], key: string): T[] {
  return all.filter((c) => c.parentKey === key);
}
