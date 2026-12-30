import { prisma } from "@/lib/prisma";

/**
 * A find with an end time (Find.expiresAt: an auction's close, read from the listing
 * at import) is over once that passes. Marked Too Late with no network call, so an
 * auction ends on its end day however long the daily check queue is. If a source
 * extended the bidding, undo it on the find's edit page.
 */
export async function markEndedAuctions(now = new Date()): Promise<number> {
  const ended = await prisma.find.updateMany({
    where: { availability: "AVAILABLE", expiresAt: { lt: now }, sourceGoneAt: null },
    data: { availability: "SOLD", sourceGoneAt: now, sourceGoneReason: "ENDED", sourceCheckedAt: now },
  });
  return ended.count;
}
