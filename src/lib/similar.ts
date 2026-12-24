/**
 * "More like this" on a find's page: plain overlap scoring over what finds
 * already carry (category, model, styles, era, sub-categories, price, title
 * words). No embeddings or model calls; the candidates come from the same
 * corner of the category tree (src/lib/queries.ts moreLikeThis).
 */

export type Likeness = {
  id: string;
  title: string;
  category: string;
  model: string | null;
  styles: string[];
  subcategories: string[];
  eraTag: string | null;
  price: number | null;
  score: number;
};

const STOP = new Set(["vintage", "antique", "original", "with", "from", "the", "and", "for", "rare", "old", "very", "good", "condition", "circa", "style", "set", "pair"]);

export function titleWords(t: string): Set<string> {
  return new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d{1,2}$/.test(w)));
}

/** How alike b is to a; higher is closer. */
export function likeness(a: Likeness, b: Likeness, aWords = titleWords(a.title)): number {
  let s = 0;
  if (a.category === b.category) s += 3;
  if (a.model && a.model === b.model) s += 4;
  s += 2 * a.styles.filter((x) => b.styles.includes(x)).length;
  s += 2 * a.subcategories.filter((x) => b.subcategories.includes(x)).length;
  if (a.eraTag && a.eraTag === b.eraTag) s += 2;
  if (a.price && b.price) {
    const r = b.price / a.price;
    s += r >= 0.5 && r <= 2 ? 2 : r >= 1 / 3 && r <= 3 ? 1 : 0;
  }
  let shared = 0;
  for (const w of titleWords(b.title)) if (aWords.has(w)) shared++;
  s += Math.min(shared, 3);
  return s;
}

/** The n most alike, best first; ties go to the better-liked find. */
export function rankAlike<T extends Likeness>(a: Likeness, pool: T[], n = 6): T[] {
  const words = titleWords(a.title);
  return pool
    .filter((b) => b.id !== a.id)
    .map((b) => ({ b, k: likeness(a, b, words) }))
    .sort((x, y) => y.k - x.k || y.b.score - x.b.score)
    .slice(0, n)
    .map((x) => x.b);
}
