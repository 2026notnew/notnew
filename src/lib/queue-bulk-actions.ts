"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import type { QueueItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { hasPhoto } from "@/lib/photos";
import { copyFindPhotos } from "@/lib/s3";
import { botUserId } from "@/lib/sourcing/run";
import { isPlainDescription } from "@/lib/sourcing/voices";
import { getCategories } from "@/lib/categories-db";
import { findDataFrom } from "@/lib/queue-find";
import { parseQueueFilter, queueWhere } from "@/lib/queue-filter";
import { logModeration, newBulkId, rejectReason } from "@/lib/moderation-log";

// Bulk review for the daily queue. Approve and Feature post straight away,
// skipping the draft step: with thousands to get through, a second click per
// find is the thing being removed. No model calls: a find gets the finder's
// write-up, or the plain line describe.ts falls back to, and can be edited on
// its page afterwards.

export type BulkAction = "approve" | "feature" | "reject";
export type BulkTarget = { ids: string[] } | { filter: Record<string, unknown> };
export type BulkResult = { done: number; noPhoto: number; gone: number; noDescription?: number };

/** One filtered run touches at most this many; run it again for the rest. */
const MAX = 5000;

export async function bulkQueue(action: BulkAction, target: BulkTarget, reason?: string): Promise<BulkResult> {
  const staff = await requireAdmin();
  if (action !== "approve" && action !== "feature" && action !== "reject") throw new Error("Unknown action");

  const where =
    "ids" in target
      ? { id: { in: target.ids.map(String).slice(0, MAX) }, status: "QUEUED" as const, ruleId: null }
      : queueWhere(parseQueueFilter(target.filter ?? {}), await getCategories());
  const asked = "ids" in target ? Math.min(target.ids.length, MAX) : null;

  let result: BulkResult;
  if (action === "reject") {
    // Read first so the log names what was rejected; then reject only those still waiting.
    const ids = await idsFor(where);
    const before = await prisma.queueItem.findMany({
      where: { id: { in: ids }, status: "QUEUED" },
      select: { id: true, url: true, title: true, sourceName: true, ruleId: true },
    });
    const reviewedAt = new Date();
    const { count } = await prisma.queueItem.updateMany({
      where: { id: { in: before.map((b) => b.id) }, status: "QUEUED" },
      data: { status: "SKIPPED", reviewedAt },
    });
    const why = rejectReason(reason);
    await logModeration(
      prisma,
      staff,
      before.map((b) => ({ action: "reject" as const, kind: "queue" as const, itemId: b.id, url: b.url, title: b.title, shop: b.sourceName, ruleId: b.ruleId, reason: why })),
      before.length > 1 ? newBulkId() : undefined,
    );
    result = { done: count, noPhoto: 0, gone: asked === null ? 0 : asked - count };
  } else {
    const items = await prisma.queueItem.findMany({
      where,
      orderBy: [{ queuedAt: "desc" }, { score: "desc" }],
      take: MAX,
      include: { categoryRef: { select: { label: true } } },
    });
    result = await approveAll(items, action === "feature", staff);
    if (asked !== null) result.gone = asked - items.length;
  }

  revalidatePath("/admin/queue");
  if (result.done && action !== "reject") revalidatePath("/");
  return result;
}

async function idsFor(where: object): Promise<string[]> {
  const rows = await prisma.queueItem.findMany({ where, select: { id: true }, take: MAX });
  return rows.map((r) => r.id);
}

async function approveAll(
  items: (QueueItem & { categoryRef: { label: string } })[],
  featured: boolean,
  staff: { id: string; username: string },
): Promise<BulkResult> {
  const botId = await botUserId();
  const now = new Date();
  const posted: { findId: string; imageUrl: string; sourceImages: string[] }[] = [];
  const approved: QueueItem[] = [];
  let noPhoto = 0;
  let noDescription = 0;
  let gone = 0;

  for (const item of items) {
    if (!hasPhoto({ images: [item.imageUrl], sourceImages: item.sourceImages })) {
      noPhoto++;
      continue;
    }
    // Never publish a stand-in like "Spotted on <shop>": an item still waiting for its
    // written description stays in the queue until the describe step has done it.
    const written = item.description && item.voice && !isPlainDescription(item.description) ? item.description : null;
    if (!written) {
      noDescription++;
      continue;
    }
    const description = written;

    // Claimed first, so a find approved meanwhile in another tab isn't posted twice.
    const findId = await prisma.$transaction(async (tx) => {
      const { count } = await tx.queueItem.updateMany({
        where: { id: item.id, status: "QUEUED" },
        data: { status: "APPROVED", reviewedAt: now },
      });
      if (!count) return null;
      const find = await tx.find.create({
        data: findDataFrom(item, {
          description,
          status: "APPROVED",
          featured,
          featuredReason: featured ? item.featuredReason : null,
          featuredAt: featured ? now : null,
          voice: item.voice,
          submittedBy: botId,
        }),
        select: { id: true },
      });
      await tx.queueItem.update({ where: { id: item.id }, data: { findId: find.id } });
      return find.id;
    });
    if (findId) {
      posted.push({ findId, imageUrl: item.imageUrl, sourceImages: item.sourceImages });
      approved.push(item);
    } else gone++;
  }
  await logModeration(
    prisma,
    staff,
    approved.map((i) => ({ action: featured ? ("feature" as const) : ("approve" as const), kind: "queue" as const, itemId: i.id, url: i.url, title: i.title, shop: i.sourceName, ruleId: i.ruleId })),
    approved.length > 1 ? newBulkId() : undefined,
  );

  // Photos copy to S3 after the response, a few at a time; until then a find
  // shows the shop's own photo, as with single Approve.
  if (posted.length) after(() => copyPhotos(posted));
  return { done: posted.length, noPhoto, gone, noDescription };
}

async function copyPhotos(list: { findId: string; imageUrl: string; sourceImages: string[] }[]) {
  const queue = [...list];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const { copied, left } = await copyFindPhotos([p.imageUrl, ...p.sourceImages]).catch(() => ({ copied: [] as string[], left: [] }));
      if (copied.length) {
        await prisma.find.updateMany({
          where: { id: p.findId, images: { isEmpty: true } },
          data: { images: copied, sourceImages: left },
        });
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}
