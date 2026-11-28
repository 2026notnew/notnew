/**
 * Picks the day's list from the pool: best first, split between US and
 * abroad, spread across categories, and no search, seller or duplicate
 * taking more than its share. Pure; no database.
 */

export type Pickable = {
  id: string;
  category: string;
  abroad: boolean;
  effective: number; // score x search weight
  searchId: string | null;
  seller: string | null;
  fingerprint: string;
};

export type PickOptions = {
  us: number; // how many US picks are still wanted today
  abroad: number; // how many from abroad
  perSearchCap: number;
  perSellerCap: number;
  /** Picks already made today, so caps hold across runs. */
  usedBySearch?: Map<string, number>;
  usedBySeller?: Map<string, number>;
  /** Fingerprints already queued, reviewed or on the site. */
  seenFingerprints?: Set<string>;
};

export function pickDaily(pool: Pickable[], opts: PickOptions): Pickable[] {
  const bySearch = new Map(opts.usedBySearch ?? []);
  const bySeller = new Map(opts.usedBySeller ?? []);
  const seen = new Set(opts.seenFingerprints ?? []);

  const lanes = (items: Pickable[]) => {
    const m = new Map<string, Pickable[]>();
    for (const c of [...items].sort((a, b) => b.effective - a.effective || a.id.localeCompare(b.id))) {
      const lane = m.get(c.category) ?? [];
      lane.push(c);
      m.set(c.category, lane);
    }
    // Category with the best candidate goes first in each round.
    return [...m.values()].sort((a, b) => b[0].effective - a[0].effective);
  };

  const allowed = (c: Pickable) =>
    !seen.has(c.fingerprint) &&
    (!c.searchId || (bySearch.get(c.searchId) ?? 0) < opts.perSearchCap) &&
    (!c.seller || (bySeller.get(c.seller) ?? 0) < opts.perSellerCap);

  const take = (c: Pickable) => {
    seen.add(c.fingerprint);
    if (c.searchId) bySearch.set(c.searchId, (bySearch.get(c.searchId) ?? 0) + 1);
    if (c.seller) bySeller.set(c.seller, (bySeller.get(c.seller) ?? 0) + 1);
  };

  // Round robin over categories, one pick per category per round.
  const draw = (queues: Pickable[][], n: number): Pickable[] => {
    const out: Pickable[] = [];
    while (out.length < n && queues.some((q) => q.length)) {
      for (const q of queues) {
        if (out.length >= n) break;
        while (q.length) {
          const c = q.shift()!;
          if (allowed(c)) {
            take(c);
            out.push(c);
            break;
          }
        }
      }
    }
    return out;
  };

  const us = lanes(pool.filter((c) => !c.abroad));
  const abroad = lanes(pool.filter((c) => c.abroad));

  const usPicks = draw(us, Math.max(0, opts.us));
  const abroadPicks = draw(abroad, Math.max(0, opts.abroad));

  // If one side ran short, fill the gap from the other.
  const short = Math.max(0, opts.us - usPicks.length) + Math.max(0, opts.abroad - abroadPicks.length);
  const fill = draw(us, short);
  fill.push(...draw(abroad, short - fill.length));

  return [...usPicks, ...abroadPicks, ...fill];
}
