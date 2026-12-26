/**
 * Models inside a maker category (Rolex: Submariner, GMT-Master...), matched
 * in titles. Pure; the list lives in CategoryModel (models-db.ts).
 */
import { hasKeyword, words } from "./posters.ts";

export type ModelRule = { categoryKey: string; slug: string; label: string; keywords: string[] };

/** Every model whose keyword is in the title, the longest matching keyword first ("explorer ii" ahead of "explorer"), then list order. */
export function modelsOf(categoryKey: string, title: string, rules: ModelRule[]): string[] {
  const text = words(title);
  const hits: { slug: string; len: number }[] = [];
  for (const r of rules) {
    if (r.categoryKey !== categoryKey) continue;
    const len = Math.max(0, ...r.keywords.filter((k) => hasKeyword(text, k)).map((k) => k.length));
    if (len) hits.push({ slug: r.slug, len });
  }
  return hits.sort((a, b) => b.len - a.len).map((h) => h.slug);
}

/** The best single model (the first of modelsOf), for price bands and similar finds. */
export function modelOf(categoryKey: string, title: string, rules: ModelRule[]): string | null {
  return modelsOf(categoryKey, title, rules)[0] ?? null;
}

/** The two columns for a find's matches: the best one and the whole list. */
export function modelFields(slugs: string[]): { model: string | null; models: string[] } {
  return { model: slugs[0] ?? null, models: slugs };
}
