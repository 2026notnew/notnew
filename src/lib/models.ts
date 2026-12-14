/**
 * Models inside a maker category (Rolex: Submariner, GMT-Master...), matched
 * in titles. Pure; the list lives in CategoryModel (models-db.ts).
 */
import { hasKeyword, words } from "./posters.ts";

export type ModelRule = { categoryKey: string; slug: string; label: string; keywords: string[] };

/** The model whose longest matching keyword is longest ("explorer ii" beats "explorer"). */
export function modelOf(categoryKey: string, title: string, rules: ModelRule[]): string | null {
  const text = words(title);
  let best: { slug: string; len: number } | null = null;
  for (const r of rules) {
    if (r.categoryKey !== categoryKey) continue;
    for (const k of r.keywords) {
      if (hasKeyword(text, k) && (!best || k.length > best.len)) best = { slug: r.slug, len: k.length };
    }
  }
  return best?.slug ?? null;
}
