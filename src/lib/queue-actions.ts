"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hasPhoto } from "@/lib/photos";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { copyFindPhotos, deleteImages } from "@/lib/s3";
import { botUserId } from "@/lib/sourcing/run";
import { chooseVoice, describeFeatured, describeFind } from "@/lib/sourcing/describe";
import { findDataFrom } from "@/lib/queue-find";
import { STARTER_SEARCHES } from "@/lib/sourcing/starter-searches";
import { logModeration, rejectReason } from "@/lib/moderation-log";

// --- The daily finds queue (ADMIN only) ---
// Approve turns a candidate into a draft find: the photo is copied to S3 and
// the description is written in the background. You read it, edit it if you
// like, and post it. Nothing is public until you press Post.

function done() {
  revalidatePath("/admin/queue");
}

export async function approveQueueItem(formData: FormData): Promise<void> {
  const staff = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const picked = String(formData.get("voice") ?? "rotate");
  const featured = formData.get("featured") === "on";
  if (!id) return;

  const item = await prisma.queueItem.findUnique({ where: { id } });
  if (!item || item.status !== "QUEUED") return;
  if (!hasPhoto({ images: [item.imageUrl], sourceImages: item.sourceImages })) {
    redirect(`/admin/queue?nophoto=${encodeURIComponent(item.title.slice(0, 80))}`);
  }

  // The photo copy (a download from the shop, then S3) can take seconds, so it
  // runs after the response like the description; until then the draft shows
  // the shop's own photo.
  // The finder's own write-up stands unless Chris picked a different author.
  const written = item.description && item.voice && (picked === "rotate" || picked === item.voice) ? item.description : null;
  const [voice, botId] = await Promise.all([
    chooseVoice(written ? item.voice : picked === "rotate" ? null : picked),
    botUserId(),
  ]);

  const find = await prisma.find.create({
    data: findDataFrom(item, {
      description: written ?? "", // else written in the background, below
      status: "DRAFT",
      featured,
      featuredReason: featured ? item.featuredReason : null,
      voice: voice.id,
      submittedBy: botId,
    }),
  });

  await prisma.queueItem.update({
    where: { id },
    data: { status: "APPROVED", reviewedAt: new Date(), findId: find.id, voice: voice.id },
  });
  await logModeration(prisma, staff, [
    { action: featured ? "feature" : "approve", kind: "queue", itemId: id, url: item.url, title: item.title, shop: item.sourceName, ruleId: item.ruleId },
  ]);

  after(() =>
    Promise.all([
      written ? null : describeFind(find.id),
      copyFindPhotos([item.imageUrl, ...item.sourceImages]).then(({ copied, left }) =>
        copied.length
          ? prisma.find.updateMany({
              where: { id: find.id, images: { isEmpty: true } },
              data: { images: copied, sourceImages: left },
            })
          : null,
      ),
    ]),
  );
  done();
}

export async function skipQueueItem(formData: FormData): Promise<void> {
  const staff = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const { count } = await prisma.queueItem.updateMany({
    where: { id, status: "QUEUED" },
    data: { status: "SKIPPED", reviewedAt: new Date() },
  });
  if (count) {
    const item = await prisma.queueItem.findUnique({ where: { id }, select: { url: true, title: true, sourceName: true, ruleId: true } });
    await logModeration(prisma, staff, [
      { action: "reject", kind: "queue", itemId: id, url: item?.url, title: item?.title, shop: item?.sourceName, ruleId: item?.ruleId, reason: rejectReason(formData.get("reason")) },
    ]);
  }
  done();
}

/** Ask a different author (or the same one) for a new description. */
export async function rewriteQueueFind(formData: FormData): Promise<void> {
  await requireAdmin();
  const findId = String(formData.get("findId") ?? "");
  const picked = String(formData.get("voice") ?? "rotate");
  if (!findId) return;

  const find = await prisma.find.findUnique({
    where: { id: findId },
    select: { status: true, queueItem: { select: { id: true } } },
  });
  if (!find || find.status !== "DRAFT" || !find.queueItem) return;

  const voice = await chooseVoice(picked === "rotate" ? null : picked);
  await prisma.find.update({ where: { id: findId }, data: { description: "", voice: voice.id } });
  await prisma.queueItem.update({ where: { id: find.queueItem.id }, data: { voice: voice.id } });

  after(() => describeFind(findId));
  done();
}

export async function postQueueFind(formData: FormData): Promise<void> {
  await requireAdmin();
  const findId = String(formData.get("findId") ?? "");
  const description = String(formData.get("description") ?? "").trim().slice(0, 2400);
  const featured = formData.get("featured") === "on";
  if (!findId || description.length < 20) return;
  const draft = await prisma.find.findUnique({ where: { id: findId }, select: { title: true, hasPhoto: true } });
  if (draft && !draft.hasPhoto) redirect(`/admin/queue?nophoto=${encodeURIComponent(draft.title.slice(0, 80))}`);

  await prisma.find.updateMany({
    where: { id: findId, status: "DRAFT", queueItem: { isNot: null }, hasPhoto: true },
    data: { description, featured, featuredAt: featured ? new Date() : null, status: "APPROVED" },
  });
  // Ticked at Post rather than Approve: the short text goes up now and the
  // long write-up replaces it in the background (kept as a revision).
  if (featured) after(() => describeFeatured(findId));
  done();
  revalidatePath("/");
}

/** Post every queue draft whose description is written. */
export async function postAllReady(): Promise<void> {
  await requireAdmin();
  const drafts = await prisma.find.findMany({
    where: { status: "DRAFT", queueItem: { isNot: null }, hasPhoto: true },
    select: { id: true, description: true },
  });
  const ready = drafts.filter((d) => d.description.trim().length >= 20).map((d) => d.id);
  if (ready.length) {
    await prisma.find.updateMany({
      where: { id: { in: ready }, status: "DRAFT", hasPhoto: true },
      data: { status: "APPROVED" },
    });
  }
  done();
  revalidatePath("/");
}

/** Changed your mind after approving: delete the draft and its photo. */
export async function dropQueueFind(formData: FormData): Promise<void> {
  const staff = await requireAdmin();
  const findId = String(formData.get("findId") ?? "");
  if (!findId) return;

  const find = await prisma.find.findUnique({
    where: { id: findId },
    select: { status: true, images: true, title: true, url: true, sourceName: true, queueItem: { select: { id: true, ruleId: true } } },
  });
  if (!find || find.status !== "DRAFT" || !find.queueItem) return;
  await logModeration(prisma, staff, [
    { action: "drop", kind: "queue", itemId: find.queueItem.id, url: find.url, title: find.title, shop: find.sourceName, ruleId: find.queueItem.ruleId, reason: rejectReason(formData.get("reason")) },
  ]);

  await prisma.queueItem.update({
    where: { id: find.queueItem.id },
    data: { status: "SKIPPED", reviewedAt: new Date() },
  });
  await prisma.find.delete({ where: { id: findId } });
  await deleteImages(find.images);
  done();
}

/** Add the starter searches you don't already have. */
/**
 * Where a starter search goes when its key isn't here: retired keys (scripts/retire-mcm.ts),
 * and on a database without the 2026-12-16 tree (scripts/category-tree.py) the tree's keys.
 */
const STARTER_FALLBACK: Record<string, string> = {
  MID_CENTURY_MODERN: "FURNITURE",
  GUITARS: "MUSIC", MI_AMPS: "MUSIC", MI_ORCHESTRAL: "MUSIC", MUSIC_INSTRUMENTS: "MUSIC", MUSIC_HIFI: "MUSIC", MUSIC_RECORDS: "MUSIC", MUSICAL_INSTRUMENTS: "MUSIC", ARCADE_PINBALL: "GAMES_TOYS",
};

export async function addStarterSearches(): Promise<void> {
  await requireAdmin();
  const existing = await prisma.savedSearch.findMany({
    select: { source: true, query: true, category: true },
  });
  const have = new Set(existing.map((s) => `${s.source}|${s.query.toLowerCase()}|${s.category}`));
  const missing = STARTER_SEARCHES.filter(
    (s) => !have.has(`${s.source}|${s.query.toLowerCase()}|${s.category}`),
  );
  if (missing.length) {
    // Categories live in the database now: a starter search naming one that was
    // retired goes where that category went, else to Curiosities.
    const keys = new Set((await prisma.category.findMany({ select: { key: true } })).map((c) => c.key));
    const categoryFor = (k: string) =>
      keys.has(k) ? k : keys.has(STARTER_FALLBACK[k] ?? "") ? STARTER_FALLBACK[k] : "CURIOSITIES";
    await prisma.savedSearch.createMany({
      data: missing.map((s) => ({
        source: s.source,
        query: s.query,
        category: categoryFor(s.category),
        minPrice: s.minPrice ?? 100,
        excludeWords: s.excludeWords ?? [],
        boostWords: s.boostWords ?? [],
      })),
    });
  }
  revalidatePath("/admin/sources");
}
