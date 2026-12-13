/**
 * Hot Finds ranking. Pure; getHotFinds (src/lib/queries.ts) feeds it recent
 * approved finds and scripts/listing-status.test.mjs tests it.
 *
 * - Votes decayed by age: (score + 1) / (ageHours + 2)^GRAVITY. The +1 lets a
 *   new find with no votes yet outrank an old one with a vote or two, so the
 *   list moves even while votes are scarce; a net-downvoted find sinks.
 * - Every sold or expired ("too late") find ranks below every available one.
 * - Ties go to the newest.
 */

export const HOT_GRAVITY = 0.6;
/** How many recent approved finds are considered. */
export const HOT_CANDIDATES = 300;

export function hotScore(score: number, createdAt: Date, now: Date): number {
  const ageHours = Math.max(0, (now.getTime() - createdAt.getTime()) / 36e5);
  return (score + 1) / Math.pow(ageHours + 2, HOT_GRAVITY);
}

export function rankHot<T extends { score: number; createdAt: Date }>(
  finds: T[],
  isAvailable: (f: T) => boolean,
  now: Date = new Date(),
  limit = 24,
): T[] {
  return finds
    .map((f) => ({ f, live: isAvailable(f), hot: hotScore(f.score, f.createdAt, now) }))
    .sort(
      (a, b) =>
        Number(b.live) - Number(a.live) ||
        b.hot - a.hot ||
        b.f.createdAt.getTime() - a.f.createdAt.getTime(),
    )
    .slice(0, limit)
    .map((x) => x.f);
}

// ---------------------------------------------------------------- variety

export const HOT_VARIETY = {
  /** Most slots any one category or shop may take. */
  perCategory: 4,
  perShop: 4,
  /** Light randomness: weighted draw from this many of the best scored. */
  pool: 60,
  /**
   * Rank weight 1 / (rank + softness)^steepness. With 4 and 2 the best find
   * makes the first 6 about 86% of loads and the 60th about 1%.
   */
  softness: 4,
  steepness: 2,
};

type Varied = { score: number; createdAt: Date; category: string; sourceSite: string; sourceName: string | null };

export const shopOf = (f: { sourceSite: string; sourceName: string | null }) =>
  `${f.sourceSite}:${(f.sourceName ?? "").toLowerCase()}`;

/**
 * Weighted sampling without replacement (Efraimidis-Spirakis): item i of the
 * ranked list gets weight 1/(i + softness)^steepness, so the best usually
 * come first but the order changes from one call to the next. Items past
 * `pool` keep their order after the sampled ones.
 */
export function weightedShuffle<T>(
  ranked: T[],
  pool: number,
  softness: number,
  rand: () => number,
  steepness = 1,
): T[] {
  const head = ranked
    .slice(0, pool)
    .map((f, i) => ({ f, k: Math.pow(rand() || 1e-12, Math.pow(i + softness, steepness)) }));
  head.sort((a, b) => b.k - a.k);
  return [...head.map((x) => x.f), ...ranked.slice(pool)];
}

/**
 * Take up to `limit` in order, at most perCategory per category and perShop
 * per shop. When that leaves the list short (too few categories or shops),
 * top up first keeping the shop cap, then keeping the category cap, then
 * from whatever is left, still in order.
 */
export function capped<T extends Varied>(items: T[], limit: number, perCategory: number, perShop: number): T[] {
  const cats = new Map<string, number>();
  const shops = new Map<string, number>();
  const out: T[] = [];
  const taken = new Set<T>();
  const pass = (catCap: number, shopCap: number) => {
    for (const f of items) {
      if (out.length >= limit) return;
      if (taken.has(f)) continue;
      const c = cats.get(f.category) ?? 0;
      const s = shops.get(shopOf(f)) ?? 0;
      if (c >= catCap || s >= shopCap) continue;
      cats.set(f.category, c + 1);
      shops.set(shopOf(f), s + 1);
      out.push(f);
      taken.add(f);
    }
  };
  pass(perCategory, perShop);
  pass(Infinity, perShop);
  pass(perCategory, Infinity);
  pass(Infinity, Infinity);
  return out;
}

/** Reorder so neighbours differ in category where possible, otherwise keeping order. */
export function interleave<T extends { category: string }>(items: T[]): T[] {
  const left = [...items];
  const out: T[] = [];
  while (left.length) {
    const prev = out[out.length - 1]?.category;
    let i = left.findIndex((f) => f.category !== prev);
    if (i < 0) i = 0;
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

/**
 * The 24 Hot Finds: ranked (rankHot), lightly shuffled, capped per category
 * and shop, interleaved. Available finds always come before sold or expired.
 */
export function variedHot<T extends Varied>(
  finds: T[],
  isAvailable: (f: T) => boolean,
  now: Date = new Date(),
  limit = 24,
  rand: () => number = Math.random,
  v = HOT_VARIETY,
): T[] {
  const ranked = rankHot(finds, isAvailable, now, finds.length);
  const live = ranked.filter(isAvailable);
  const gone = ranked.filter((f) => !isAvailable(f));
  const liveOut = interleave(capped(weightedShuffle(live, v.pool, v.softness, rand, v.steepness), limit, v.perCategory, v.perShop));
  const goneOut = interleave(capped(gone, limit - liveOut.length, v.perCategory, v.perShop));
  return [...liveOut, ...goneOut];
}

// ---------------------------------------------------------------- featured

/**
 * The home page's Featured row: a fresh random pick on every load from featured
 * finds that are available and have a photo (the first is the hero), topped up
 * from the best Hot Finds that qualify, never twice the same find.
 */
export function pickFeatured<T extends { id: string }>(
  featured: T[],
  hotRanked: T[],
  qualifies: (f: T) => boolean,
  n = 4,
  rand: () => number = Math.random,
): T[] {
  const pool = featured.filter(qualifies);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out = pool.slice(0, n);
  const seen = new Set(out.map((f) => f.id));
  for (const f of hotRanked) {
    if (out.length >= n) break;
    if (!seen.has(f.id) && qualifies(f)) {
      out.push(f);
      seen.add(f.id);
    }
  }
  return out;
}
