import type { SourceSite } from "@prisma/client";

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
};

/** Label for where a find came from: an OTHER find shows its shop's own name. */
export function sourceLabel(site: SourceSite, sourceName?: string | null): string {
  return site === "OTHER" && sourceName ? sourceName : SOURCE_LABELS[site];
}
