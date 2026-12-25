/**
 * Pure routing rules the data checks apply to published finds (project
 * decisions in docs/categories.md and the category notes): toys are never
 * Motoring, and "Indian" alone is not a motorcycle. Kept free of the database
 * so tests/data/rules.test.mjs covers them.
 */

/** Words that make a title a toy or a scale model, not a vehicle. */
export const TOY_RE =
  /\b(toy|toys|tinplate|tin[- ]plate|die-?cast|pedal car|matchbox|dinky|corgi|hot wheels|tonka|slot car|toy train)\b/i;

/** Dealer promos and factory styling models stay automobilia (Chris, 2026-12-20). */
export const PROMO_RE = /\b(promo|promotional|styling|dealer|salesman|factory)\b/i;

/** What makes "Indian" mean the motorcycle make. */
export const MOTORCYCLE_CONTEXT_RE =
  /\b(motorcycle|motorbike|motocycle|moto|bike|chief|chieftain|scout|roadmaster|springfield|four|sport scout|ace|powerplus|wigwam|hendee)\b/i;

const MOTORING_ROOTS = new Set(["motoring", "transportation"]);

/** A toy or toy-train title sitting under Motoring. `path` is the slug chain from the root. */
export function toyInMotoring(title: string, path: string[]): boolean {
  return MOTORING_ROOTS.has(path[0] ?? "") && TOY_RE.test(title) && !PROMO_RE.test(title);
}

/** "Indian" without motorcycle context, filed under Motorcycles. */
export function bareIndianInMotorcycles(title: string, path: string[]): boolean {
  return (
    path.some((s) => s.startsWith("motorcycles")) &&
    /\bindian\b/i.test(title) &&
    !MOTORCYCLE_CONTEXT_RE.test(title)
  );
}

/** Price values that are almost always dummy or glitched, not real asking prices. */
export function priceGlitch(f: { price: number | null; priceAmount: number | null; priceWas: number | null }): string | null {
  if (f.price !== null && f.price <= 0) return "price is zero or negative";
  if (f.price !== null && f.price >= 250_000) return `price $${Math.round(f.price).toLocaleString("en-US")} is over $250,000`;
  const a = f.priceAmount;
  if (a !== null && a >= 1_000_000 && Number.isInteger(Math.log10(a))) return `round dummy price ${a}`;
  if (f.price === null && a !== null && a > 0) return "has an asking price but no dollar price";
  if (f.price !== null && f.priceWas !== null && f.priceWas < f.price) return "price drop is lower than the current price";
  return null;
}
