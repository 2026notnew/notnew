/**
 * Watch makers and their spellings (config/watch-brands.json), as theme
 * keywords: themes-db.ts adds them to the Theme rows of the same name, and
 * routeToThemed() adds the in-Wristwatches ones when it picks a child. Pure.
 */
import cfg from "../../config/watch-brands.json" with { type: "json" };
import { words } from "./posters.ts";
import { matchesAny } from "./keywords.ts";

export type WatchBrand = {
  label: string;
  theme: string;
  key: string;
  slug?: string;
  create?: boolean;
  aliases: string[];
  inWatches?: string[];
};

export const WATCH_BRANDS: WatchBrand[] = (cfg as { brands: WatchBrand[] }).brands;
const MODELS: Record<string, string[]> = (cfg as { models: Record<string, string[]> }).models;

/**
 * Every way a spelling can be written once words() has lower-cased it and
 * dropped dots and accents: its words joined by a space, a hyphen or nothing.
 */
export function spellings(alias: string): string[] {
  const toks = words(alias).trim().split(/[\s-]+/).filter(Boolean);
  if (!toks.length) return [];
  let out = [toks[0]];
  for (const t of toks.slice(1, 5)) out = out.flatMap((s) => [`${s} ${t}`, `${s}-${t}`, `${s}${t}`]);
  return [...new Set(out)];
}

const expand = (list: string[] = []) => [...new Set(list.flatMap(spellings))];

/** Keywords that name the maker anywhere (theme -> keywords). */
export const BRAND_KEYWORDS: Map<string, string[]> = new Map(WATCH_BRANDS.map((b) => [b.theme, expand(b.aliases)]));

/** Extra keywords that count only when choosing among a parent's children (theme -> keywords). */
export const CHILD_KEYWORDS: Map<string, string[]> = new Map([
  ...WATCH_BRANDS.map((b): [string, string[]] => [b.theme, expand(b.inWatches)]),
  ...Object.entries(MODELS).map(([theme, kws]): [string, string[]] => [theme, expand(kws)]),
]);

/** The maker a title names, first in config order; in Wristwatches the looser spellings count too. */
export function brandOf(title: string, inWatches = false): WatchBrand | null {
  const text = words(title);
  return (
    WATCH_BRANDS.find((b) => matchesAny(text, [...(BRAND_KEYWORDS.get(b.theme) ?? []), ...(inWatches ? (CHILD_KEYWORDS.get(b.theme) ?? []) : [])])) ??
    null
  );
}

/** Theme rules with the spellings above merged in; brands without a row are left to the script that makes them. */
export function withBrandKeywords<T extends { theme: string; keywords: string[] }>(rows: T[]): T[] {
  return rows.map((r) => {
    const extra = BRAND_KEYWORDS.get(r.theme);
    return extra?.length ? { ...r, keywords: [...new Set([...r.keywords, ...extra])] } : r;
  });
}
