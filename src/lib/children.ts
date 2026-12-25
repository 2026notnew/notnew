/**
 * Category suggestions from importer themes (the Theme table, seeded from
 * config/import-finds.json). Pure helpers; no database, no AI.
 */
import importRules from "../../config/import-finds.json" with { type: "json" };
import suggestConfig from "../../config/category-suggestions.json" with { type: "json" };
import { words } from "./posters.ts";
import { matchesAny } from "./keywords.ts";
import { CHILD_KEYWORDS as BRAND_CHILD_KEYWORDS } from "./watch-brands.ts";
import childKeywords from "../../config/child-keywords.json" with { type: "json" };

/** Words that count only among a parent's children: the watch spellings plus config/child-keywords.json. */
const CHILD_KEYWORDS: Map<string, string[]> = new Map(BRAND_CHILD_KEYWORDS);
for (const [theme, kws] of Object.entries((childKeywords as { children: Record<string, string[]> }).children)) {
  CHILD_KEYWORDS.set(theme, [...(CHILD_KEYWORDS.get(theme) ?? []), ...kws]);
}

export const SUGGEST = suggestConfig as {
  threshold: number;
  examples: number;
  moveFrom: string[];
  ignoreThemes: string[];
  discover: { minItems: number; minLength: number; stopwords: string[] };
  crossRoutes?: Record<string, string[]>;
};

export type ThemeRule = { theme: string; keywords: string[] };

/** The config's themes, the seed for the Theme table and the fallback before it's filled. */
export const CONFIG_THEMES: ThemeRule[] = (importRules as { themes: ThemeRule[] }).themes;

let THEMES: ThemeRule[] = CONFIG_THEMES;

/** Swap in the live list (the Theme table, via themes-db.ts). */
export function setThemes(rules: ThemeRule[]): void {
  if (rules.length) THEMES = rules;
}

export function currentThemes(): ThemeRule[] {
  return THEMES;
}

/** The stored theme, else the first theme rule whose keywords are in the title. */
export function themeOf(item: { title: string; theme?: string | null }, rules: ThemeRule[] = THEMES): string | null {
  if (item.theme) return item.theme.toLowerCase();
  const text = words(item.title);
  return rules.find((r) => matchesAny(text, r.keywords))?.theme ?? null;
}

/**
 * New themes from plain word counts: a word that keeps turning up in feeder
 * (Curiosities) titles no theme claims yet becomes a one-word theme once it
 * names at least minItems of them. Words naming mostly the same items are
 * folded into one theme as extra keywords. Free and dumb: it finds
 * "hiroshige", never "japanese art"; the Claude scout does the grouping.
 */
export function discoverWordThemes(
  items: { category: string; title: string; theme?: string | null }[],
  rules: ThemeRule[],
  cfg: Pick<typeof SUGGEST, "moveFrom" | "discover"> = SUGGEST,
): ThemeRule[] {
  const stop = new Set(cfg.discover.stopwords);
  const taken = new Set(rules.flatMap((r) => [r.theme, ...r.keywords.map((k) => k.toLowerCase())]));
  const byWord = new Map<string, Set<number>>();
  items.forEach((it, i) => {
    if (!cfg.moveFrom.includes(it.category) || themeOf(it, rules)) return;
    for (const w of new Set(words(it.title).trim().split(" "))) {
      if (w.length < cfg.discover.minLength || !/^[a-z][a-z-]*[a-z]$/.test(w) || stop.has(w) || taken.has(w)) continue;
      const set = byWord.get(w) ?? new Set<number>();
      set.add(i);
      byWord.set(w, set);
    }
  });
  const big = [...byWord.entries()]
    .filter(([, ids]) => ids.size >= cfg.discover.minItems)
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  const out: { rule: ThemeRule; ids: Set<number> }[] = [];
  for (const [w, ids] of big) {
    const home = out.find((o) => [...ids].filter((i) => o.ids.has(i)).length >= 0.8 * ids.size);
    if (home) home.rule.keywords.push(w);
    else out.push({ rule: { theme: w, keywords: [w] }, ids });
  }
  return out.map((o) => o.rule);
}

/** Accents and letters like ø folded to plain ASCII first, so "Universal Genève" is universal-geneve, not universal-gen-ve. */
export function slugOf(theme: string): string {
  return words(theme).trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function keyOf(theme: string): string {
  return slugOf(theme).toUpperCase().replace(/-/g, "_");
}

export function labelOf(slugOrTheme: string): string {
  return slugOrTheme
    .split(/[-\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** Label for a child slug carried in an item's subcategories (rock, advertising). */
export const childLabel = labelOf;

export type ThemeCount = {
  theme: string;
  count: number;
  breakdown: Record<string, number>; // category key -> items there now
  movable: number; // items in moveFrom, the ones accepting would move
  examples: string[];
};

/**
 * Count items per theme across categories, leaving out themes that already
 * have a category (by theme, slug or key) or are ignored. Returns the ones
 * at or over the threshold, biggest first.
 */
export function themeCounts(
  items: { category: string; title: string; theme?: string | null }[],
  existing: { key: string; slug: string; theme: string | null }[],
  cfg: Pick<typeof SUGGEST, "threshold" | "examples" | "moveFrom" | "ignoreThemes"> = SUGGEST,
  rules: ThemeRule[] = THEMES,
): ThemeCount[] {
  const taken = new Set(existing.flatMap((c) => [c.theme ?? "", c.slug, c.key]));
  const buckets = new Map<string, ThemeCount>();
  for (const it of items) {
    const theme = themeOf(it, rules);
    if (!theme || cfg.ignoreThemes.includes(theme)) continue;
    if (taken.has(theme) || taken.has(slugOf(theme)) || taken.has(keyOf(theme))) continue;
    const b = buckets.get(theme) ?? { theme, count: 0, breakdown: {}, movable: 0, examples: [] };
    b.count++;
    b.breakdown[it.category] = (b.breakdown[it.category] ?? 0) + 1;
    if (cfg.moveFrom.includes(it.category)) {
      b.movable++;
      if (b.examples.length < cfg.examples) b.examples.push(it.title);
    }
    buckets.set(theme, b);
  }
  return [...buckets.values()].filter((b) => b.count >= cfg.threshold).sort((a, b) => b.count - a.count);
}

export type ThemedCategory = { key: string; theme: string | null; parentKey: string | null };

/**
 * Where an item should live given themed categories:
 *  - landed in the feeder (Curiosities): the category whose theme it matches;
 *  - landed in a parent with themed children (Watches > Rolex): the child whose
 *    theme it matches, judged on the children's themes alone, so an earlier
 *    unrelated theme can't hide the maker;
 *  - otherwise where it is.
 */
export function routeToThemed(
  category: string,
  item: { title: string; theme?: string | null },
  themed: ThemedCategory[],
  rules: ThemeRule[] = THEMES,
): string {
  if (SUGGEST.moveFrom.includes(category)) {
    const theme = themeOf(item, rules);
    const hit = theme ? themed.find((c) => c.theme === theme) : undefined;
    return hit ? routeToThemed(hit.key, { title: item.title }, themed, rules) : category;
  }
  // Into the matching child, then on down (Musical Instruments > Guitars & Basses > Gibson).
  const kids = themed.filter((c) => c.parentKey === category && c.theme);
  // Inside a parent the looser spellings count too: a bare "Tudor" or "Daytona" in Wristwatches > Rolex.
  const kidRules = rules
    .filter((r) => kids.some((k) => k.theme === r.theme))
    .map((r) => (CHILD_KEYWORDS.get(r.theme)?.length ? { ...r, keywords: [...r.keywords, ...CHILD_KEYWORDS.get(r.theme)!] } : r));
  const theme = kids.length ? themeOf({ title: item.title }, kidRules) : null;
  const hit = theme ? kids.find((k) => k.theme === theme)?.key : undefined;
  if (hit) return routeToThemed(hit, { title: item.title }, themed, rules);
  // Items the finder files broadly (a guitar sent as "Music") hop to the right tree.
  for (const to of SUGGEST.crossRoutes?.[category] ?? []) {
    const there = routeToThemed(to, { title: item.title }, themed, rules);
    if (there !== to) return there;
  }
  return category;
}
