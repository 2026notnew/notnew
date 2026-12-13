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
