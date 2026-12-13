/**
 * Category suggestions from importer themes (config/import-finds.json).
 * Pure helpers; no database, no AI.
 */
import importRules from "../../config/import-finds.json" with { type: "json" };
import suggestConfig from "../../config/category-suggestions.json" with { type: "json" };
import { hasKeyword, words } from "./posters.ts";

export const SUGGEST = suggestConfig as {
  threshold: number;
  examples: number;
  moveFrom: string[];
  ignoreThemes: string[];
};

const THEMES = (importRules as { themes: { theme: string; keywords: string[] }[] }).themes;

/** The stored theme, else the first theme rule whose keywords are in the title. */
export function themeOf(item: { title: string; theme?: string | null }): string | null {
  if (item.theme) return item.theme.toLowerCase();
  const text = words(item.title);
  return THEMES.find((r) => r.keywords.some((k) => hasKeyword(text, k)))?.theme ?? null;
}

export function slugOf(theme: string): string {
  return theme.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function keyOf(theme: string): string {
  return theme.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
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
): ThemeCount[] {
  const taken = new Set(existing.flatMap((c) => [c.theme ?? "", c.slug, c.key]));
  const buckets = new Map<string, ThemeCount>();
  for (const it of items) {
    const theme = themeOf(it);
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
