/**
 * Deterministic ranking for queue candidates: about 0 to 100 points, then a
 * multiplier for how often you approve that search's picks. No AI.
 */
import { BOOST_WORDS } from "./config";
import { countHits } from "./filters";

export type ScoreInput = {
  title: string;
  listedAt: Date | null;
  photoCount: number;
  eraYear: number | null;
  favorites: number | null; // Etsy favorites; null where the source has none
  boostWords: string[]; // the saved search's own boost words
};

const DAY = 86_400_000;

export function scoreCandidate(c: ScoreInput, now: Date): number {
  // Fresh listings first: 30 points on day one, nothing after three weeks.
  let fresh = 8; // date unknown
  if (c.listedAt) {
    const days = Math.max(0, (now.getTime() - c.listedAt.getTime()) / DAY);
    fresh = Math.max(0, 30 * (1 - days / 21));
  }

  // More photos usually means a seller who knows what they have.
  const photos = Math.min(8, Math.max(0, c.photoCount)) * 2.5;

  // Older is more interesting.
  let era = 0;
  if (c.eraYear !== null) {
    const age = now.getFullYear() - c.eraYear;
    era = age >= 75 ? 20 : age >= 50 ? 15 : age >= 30 ? 10 : age >= 20 ? 5 : 0;
  }

  const boosts = Math.min(20, 5 * countHits(c.title, [...BOOST_WORDS, ...c.boostWords]));

  // Etsy favorites: 10 points at 100 or more.
  const favs = c.favorites ? 10 * Math.min(1, Math.log10(1 + c.favorites) / 2) : 0;

  return Math.round((fresh + photos + era + boosts + favs) * 10) / 10;
}

/**
 * How much a search's picks count, from your past approvals and skips:
 * 1 with no history, up to 2 for a search you nearly always approve, down
 * to 0.25 for one you nearly always skip.
 */
export function searchWeight(approved: number, skipped: number): number {
  const rate = (approved + 1) / (approved + skipped + 2);
  return Math.min(2, Math.max(0.25, rate / 0.5));
}
