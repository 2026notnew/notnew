/** Wording for member listings on cards and pages (docs/member-listings.md). */
import { DELIVERY_LABELS, type DeliveryKey } from "./listing-form";
import { metaDescription } from "./seo";

export const MEMBER_BADGE = "Listed by a member";

export const deliveryText = (d: string | null | undefined): string | null =>
  d && d in DELIVERY_LABELS ? DELIVERY_LABELS[d as DeliveryKey] : null;

/** "Listed by a member: chrism" on the page; the username is the member's public one. */
export const listedBy = (username: string): string => `${MEMBER_BADGE}: ${username}`;

/** Search-result text for a listing: the write-up, then where it is. The location is town and region only. */
export function listingMetaDescription(description: string, location: string | null): string {
  const where = location ? ` For sale in ${location}.` : " For sale by a member.";
  return `${metaDescription(description, 155 - where.length)}${where}`;
}

/** The banner for a listing its owner marked sold. */
export const SOLD_BY_SELLER = "Too late — the seller has marked this sold.";
