/**
 * Checks on a member's own-item form (docs/member-listings.md). Pure, so `npm run
 * test:member-listings` covers it; the action adds what needs the database (category, account,
 * rate limits, moderation).
 */
import { CONDITIONS, type ConditionKey } from "./condition";

export const MAX_LISTING_PHOTOS = 10;
export const DELIVERY_OPTIONS = ["LOCAL_PICKUP", "SHIPS", "BOTH"] as const;
export type DeliveryKey = (typeof DELIVERY_OPTIONS)[number];
export const DELIVERY_LABELS: Record<DeliveryKey, string> = {
  LOCAL_PICKUP: "Local pickup only",
  SHIPS: "Will ship",
  BOTH: "Pickup or shipping",
};

export type ListingInput = {
  title: string;
  description: string;
  category: string;
  priceRaw: string;
  condition: string;
  location: string;
  delivery: string;
  bestOffer: boolean;
  owns: boolean;
  images: string[]; // already filtered to photos we host
};

export type ListingValue = {
  title: string;
  description: string;
  category: string;
  priceAmount: number;
  condition: ConditionKey;
  location: string;
  delivery: DeliveryKey;
  bestOffer: boolean;
  images: string[];
};

// "123 Main St", "Apt 4": a street address is not what a listing shows, only town and region.
const STREET = /^\s*\d+\s+[\w.' -]+\b(st|street|ave|avenue|rd|road|blvd|boulevard|ln|lane|dr|drive|ct|court|way|pl|place|hwy|highway)\b|\b(apt|unit|suite|ste|po box)\b/i;

export function validateListing(i: ListingInput): { value: ListingValue } | { error: string } {
  const title = i.title.trim();
  const description = i.description.trim();
  const location = i.location.trim();
  if (title.length < 4) return { error: "Give it a real title." };
  if (title.length > 120) return { error: "Keep the title under 120 characters." };
  if (description.length < 20) return { error: "Describe the item in a sentence or two (20+ characters): what it is, its condition, anything wrong with it." };
  if (description.length > 4000) return { error: "Keep the description under 4,000 characters." };
  if (!i.category) return { error: "Pick a category." };
  const price = i.priceRaw.trim() ? Number(i.priceRaw) : NaN;
  if (!Number.isFinite(price) || price <= 0) return { error: "Enter your asking price as a number." };
  if (price > 10_000_000) return { error: "That price looks too high. Check it." };
  const condition = (CONDITIONS as readonly string[]).includes(i.condition) ? (i.condition as ConditionKey) : "UNKNOWN";
  if (condition === "UNKNOWN") return { error: "Say what condition it is in." };
  if (location.length < 2) return { error: "Add the town and region it's in, for example Portland, OR." };
  if (location.length > 120) return { error: "Keep the location short: town and region." };
  if (STREET.test(location)) return { error: "Give only the town and region, not a street address." };
  if (!(DELIVERY_OPTIONS as readonly string[]).includes(i.delivery)) return { error: "Say whether it's pickup, shipping or both." };
  if (!i.owns) return { error: "Confirm that the item is yours to sell." };
  if (i.images.length < 1) return { error: "Add at least one photo." };
  if (i.images.length > MAX_LISTING_PHOTOS) return { error: `Add at most ${MAX_LISTING_PHOTOS} photos.` };
  return {
    value: {
      title,
      description,
      category: i.category,
      priceAmount: Math.round(price * 100) / 100,
      condition,
      location,
      delivery: i.delivery as DeliveryKey,
      bestOffer: i.bestOffer,
      images: [...new Set(i.images)],
    },
  };
}

/**
 * Our usernames start as the part of the email before the @ when someone has not picked one,
 * and a listing shows the username. Don't publish an email address by accident.
 */
export function usernameLooksLikeEmail(username: string, email: string): boolean {
  const local = email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
  const u = username.toLowerCase().replace(/\d{4}$/, ""); // the collision suffix
  return !!local && (username.toLowerCase() === local || u === local);
}

/** What a person sees as the state of their listing. */
export function listingState(f: { status: string; availability: string }): { label: string; tone: "live" | "wait" | "gone" | "no" } {
  if (f.status === "PENDING") return { label: "In review", tone: "wait" };
  if (f.status === "REJECTED") return { label: "Not approved", tone: "no" };
  if (f.status !== "APPROVED") return { label: "Not published", tone: "wait" };
  if (f.availability === "SOLD") return { label: "Sold", tone: "gone" };
  if (f.availability === "EXPIRED") return { label: "Taken down", tone: "gone" };
  return { label: "Live", tone: "live" };
}

/**
 * Did an edit change what a moderator approved? Title, write-up, category and photos send a
 * live listing back to the queue (so approved text and photos can't be swapped afterward);
 * price, offers, condition, place and delivery do not.
 */
export function materialChange(
  before: { title: string; description: string; category: string; images: string[] },
  after: { title: string; description: string; category: string; images: string[] },
): boolean {
  return (
    before.title.trim() !== after.title.trim() ||
    before.description.trim() !== after.description.trim() ||
    before.category !== after.category ||
    before.images.length !== after.images.length ||
    before.images.some((u, i) => u !== after.images[i])
  );
}
