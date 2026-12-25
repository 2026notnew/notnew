"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { logModeration, rejectReason } from "@/lib/moderation-log";

// Items a moderation rule holds wait on the moderation homepage. Releasing one
// puts it into the daily queue like any other; rejecting it removes it.

function done() {
  revalidatePath("/admin");
  revalidatePath("/admin/held");
  revalidatePath("/admin/queue");
}

export async function releaseHeld(formData: FormData): Promise<void> {
  const staff = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const item = await prisma.queueItem.findUnique({ where: { id }, select: { status: true, ruleId: true, holdReason: true, url: true, title: true, sourceName: true } });
  if (!item || item.status !== "QUEUED" || !item.ruleId) return;
  await prisma.queueItem.updateMany({ where: { id, status: "QUEUED", ruleId: { not: null } }, data: { ruleId: null, holdReason: null } });
  await logModeration(prisma, staff, [
    { action: "hold_release", kind: "queue", itemId: id, url: item.url, title: item.title, shop: item.sourceName, ruleId: item.ruleId, reason: item.holdReason },
  ]);
  done();
}

export async function rejectHeld(formData: FormData): Promise<void> {
  const staff = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const item = await prisma.queueItem.findUnique({ where: { id }, select: { status: true, ruleId: true, url: true, title: true, sourceName: true } });
  if (!item || item.status !== "QUEUED" || !item.ruleId) return;
  await prisma.queueItem.updateMany({ where: { id, status: "QUEUED", ruleId: { not: null } }, data: { status: "SKIPPED", reviewedAt: new Date() } });
  await logModeration(prisma, staff, [
    { action: "reject", kind: "queue", itemId: id, url: item.url, title: item.title, shop: item.sourceName, ruleId: item.ruleId, reason: rejectReason(formData.get("reason")) },
  ]);
  done();
}
