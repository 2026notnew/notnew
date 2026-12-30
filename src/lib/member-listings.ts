/**
 * Member-listed items (docs/member-listings.md): a member's own item for sale, as opposed
 * to a find, which shares someone else's listing and links out to it.
 */

/**
 * Off until the whole feature is built and AWS prod is ready. Nothing member-facing shows
 * unless this is on; staff-only previews can ask for it separately.
 */
export function memberListingsEnabled(): boolean {
  return process.env.MEMBER_LISTINGS_ENABLED === "1";
}

export const isListing = (f: { kind: string }): boolean => f.kind === "LISTING";

/**
 * Keep only rows that have an outside link (finds, not member listings), and say so in the
 * type. For scripts and crawlers that read `url` and have nothing to do with listings.
 */
export function linked<T extends { url: string | null }>(rows: readonly T[]): (T & { url: string })[] {
  return rows.filter((r): r is T & { url: string } => r.url !== null);
}

/**
 * Spread into a Find `where` that feeds public pages, feeds and alerts: with the feature off,
 * member listings do not exist for visitors. Staff previews pass `staff = true`.
 */
export function publicKinds(staff = false): { kind?: "FIND" } {
  return memberListingsEnabled() || staff ? {} : { kind: "FIND" };
}
