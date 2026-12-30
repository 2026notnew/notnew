/**
 * Abuse controls for member listings (config/listing-rules.json). Pure, so
 * `npm run test:listing-trust` covers it; the actions read the counts from the database.
 */
import rules from "../../config/listing-rules.json" with { type: "json" };

export type OpenFlag = { userId: string; reason: string };

/**
 * Should these open reports pull a live listing back for a closer look? Counts different
 * members only (one person reporting twice, or from two reasons, is one voice), and only
 * the serious reasons: a wrong category or a sold item is not a reason to hide.
 */
export function reportsHideListing(flags: OpenFlag[]): { hide: boolean; reason: string | null } {
  const serious = flags.filter((f) => rules.autoHide.reasons.includes(f.reason));
  const people = new Set(serious.map((f) => f.userId));
  if (people.size < rules.autoHide.reports) return { hide: false, reason: null };
  const why = [...new Set(serious.map((f) => f.reason))].join(", ");
  return { hide: true, reason: `RPT: reported by ${people.size} members (${why})` };
}

export type SellerStats = {
  /** Listings not yet decided or still on sale (Pending, or Approved and available). */
  active: number;
  /** Listings this member submitted in the last 24 hours. */
  today: number;
  /** Their oldest approved listing, or null if none has been approved. */
  oldestApproved: Date | null;
};

/** The limits on a seller whose track record is short; null when they may go ahead. */
export function newSellerLimit(s: SellerStats, now = new Date()): string | null {
  const aged = s.oldestApproved && now.getTime() - s.oldestApproved.getTime() >= rules.newSeller.trustedAfterDays * 86_400_000;
  if (aged) return null;
  if (s.active >= rules.newSeller.maxActive)
    return `New sellers can have ${rules.newSeller.maxActive} listings open at a time. Once a listing has been live for ${rules.newSeller.trustedAfterDays} days, that limit goes away.`;
  if (s.today >= rules.newSeller.maxPerDay) return "You've listed several items today. Try again tomorrow.";
  return null;
}
