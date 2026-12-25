import type { PrismaClient } from "@prisma/client";

/** The one-tap reasons offered beside Reject. */
export const REJECT_REASONS = ["modern", "sold", "dupe", "no/placeholder photo", "not interesting", "Nazi/gun", "wrong price"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export function rejectReason(raw: unknown): RejectReason | null {
  return REJECT_REASONS.includes(raw as RejectReason) ? (raw as RejectReason) : null;
}

export type ModerationEntry = {
  action: "approve" | "feature" | "reject" | "drop" | "find_approve" | "find_reject" | "unpublish" | "delete" | "rule_block" | "spam_hold" | "hold_release";
  kind: "queue" | "find" | "import";
  itemId?: string | null;
  url?: string | null;
  title?: string | null;
  shop?: string | null;
  ruleId?: string | null;
  reason?: string | null;
};
type Actor = { id: string; username: string } | { id: null; username: string };

export const newBulkId = () => globalThis.crypto.randomUUID();

/**
 * Write log rows. A failure is printed, never thrown: losing a log row must not
 * undo or block the moderation action it describes.
 */
export async function logModeration(
  db: Pick<PrismaClient, "moderationLog">,
  actor: Actor,
  entries: ModerationEntry[],
  bulkId?: string,
): Promise<void> {
  if (!entries.length) return;
  try {
    await db.moderationLog.createMany({
      data: entries.map((e) => ({
        actorId: actor.id,
        actorName: actor.username,
        action: e.action,
        kind: e.kind,
        itemId: e.itemId ?? null,
        url: e.url ?? null,
        title: e.title?.slice(0, 300) ?? null,
        shop: e.shop ?? null,
        ruleId: e.ruleId ?? null,
        reason: e.reason?.slice(0, 300) ?? null,
        bulkId: bulkId ?? null,
      })),
    });
  } catch (err) {
    console.error("moderation log write failed:", (err as Error).message);
  }
}
