/**
 * Up/down price arrows: each find against similar finds' asking prices.
 * Pure, so scripts and tests run it on the same rows the site does.
 *
 * Similar = the most specific group with enough other priced finds, tried in
 * order: same category and model, then the category, then each parent
 * category. The first group with MIN_COMPS others decides; if its prices are
 * too spread out to say what typical is, the find gets no arrow rather than
 * falling back to a broader, even less like-for-like group.
 */

export type PricePoint = { id: string; category: string; model: string | null; price: number };
export type PriceBand = {
  dir: "high" | "low";
  typical: number; // median of the others in the group, dollars
  n: number; // how many others it was compared with
  categoryKey: string;
  model: string | null;
};

export const MIN_COMPS = 5;
// p75/p25 of the others. Above this the group mixes items of different kinds
// (a $750 poster and a $310,000 Porsche), so cheap or dear means nothing.
export const MAX_SPREAD = 2.5;
// Beyond the quartile it must also be this far from the median, so a tight
// group doesn't flag a find that is only a few percent off typical.
export const LOW_RATIO = 0.8;
export const HIGH_RATIO = 1.25;

function quantile(sorted: number[], skip: number, q: number): number {
  const n = sorted.length - 1;
  const at = (i: number) => sorted[i < skip ? i : i + 1];
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return at(lo) + (at(hi) - at(lo)) * (pos - lo);
}

function indexOf(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function priceBands(
  points: PricePoint[],
  parentOf: Map<string, string | null>,
): Map<string, PriceBand> {
  const chainOf = (cat: string): string[] => {
    const out: string[] = [];
    for (let c: string | null | undefined = cat; c && !out.includes(c); c = parentOf.get(c)) out.push(c);
    return out;
  };
  const groups = new Map<string, number[]>();
  const add = (k: string, v: number) => {
    const g = groups.get(k);
    if (g) g.push(v);
    else groups.set(k, [v]);
  };
  const chains = new Map<string, string[]>();
  for (const p of points) {
    if (!(p.price > 0)) continue;
    let chain = chains.get(p.category);
    if (!chain) chains.set(p.category, (chain = chainOf(p.category)));
    if (p.model) add(`${p.category}|${p.model}`, p.price);
    for (const c of chain) add(c, p.price);
  }
  for (const g of groups.values()) g.sort((a, b) => a - b);

  const out = new Map<string, PriceBand>();
  for (const p of points) {
    if (!(p.price > 0)) continue;
    const keys = [...(p.model ? [`${p.category}|${p.model}`] : []), ...chains.get(p.category)!];
    const key = keys.find((k) => groups.get(k)!.length - 1 >= MIN_COMPS);
    if (!key) continue;
    const sorted = groups.get(key)!;
    const skip = indexOf(sorted, p.price);
    const p25 = quantile(sorted, skip, 0.25);
    const med = quantile(sorted, skip, 0.5);
    const p75 = quantile(sorted, skip, 0.75);
    if (!(p25 > 0) || p75 / p25 > MAX_SPREAD) continue;
    const dir =
      p.price <= p25 && p.price <= med * LOW_RATIO
        ? "low"
        : p.price >= p75 && p.price >= med * HIGH_RATIO
          ? "high"
          : null;
    if (!dir) continue;
    const [categoryKey, model = null] = key.includes("|") ? key.split("|") : [key];
    out.set(p.id, { dir, typical: med, n: sorted.length - 1, categoryKey, model });
  }
  return out;
}
