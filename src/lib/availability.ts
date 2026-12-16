import type { Availability } from "@prisma/client";
import { goneText } from "@/lib/ingest/listing-status";

export type EffectiveAvailability = Availability;

/**
 * A find is EXPIRED once it's past its expiresAt date, even if no one has
 * marked it so. An explicit SOLD/EXPIRED status always wins.
 */
export function effectiveAvailability(find: {
  availability: Availability;
  expiresAt: Date | null;
}): EffectiveAvailability {
  if (find.availability !== "AVAILABLE") return find.availability;
  if (find.expiresAt && find.expiresAt.getTime() < Date.now()) return "EXPIRED";
  return "AVAILABLE";
}

/**
 * Every live find before every sold or expired one, each group keeping the
 * order it came in. Queries also sort on availability so a `take` limit keeps
 * the live ones; this catches finds past expiresAt that nobody marked.
 */
export function liveFirst<T extends { availability: Availability; expiresAt: Date | null }>(finds: T[]): T[] {
  const live: T[] = [];
  const gone: T[] = [];
  for (const f of finds) (effectiveAvailability(f) === "AVAILABLE" ? live : gone).push(f);
  return [...live, ...gone];
}

/** Prisma orderBy key: the enum sorts AVAILABLE, SOLD, EXPIRED. */
export const LIVE_FIRST = { availability: "asc" } as const;

/**
 * The banner line for an unavailable find. When the listing checker saw the
 * listing go, it says what the source said ("this eBay listing has ended").
 */
export function unavailableLine(
  avail: EffectiveAvailability,
  sourceLabel: string,
  sourceGoneReason: string | null,
): string {
  if (avail === "SOLD") {
    const why = goneText(sourceGoneReason);
    return why
      ? `Too late — this ${sourceLabel} listing ${why}.`
      : "Too late — this item has sold.";
  }
  return "This item is no longer available.";
}

export const AVAILABILITY_LABELS: Record<Availability, string> = {
  AVAILABLE: "Available",
  SOLD: "Too Late",
  EXPIRED: "No longer available",
};
