"use server";

import { logModeration, newBulkId, rejectReason } from "@/lib/moderation-log";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { describeFeatured, draftDescription } from "@/lib/sourcing/describe";
import { inferCountry, normalizeCountry } from "@/lib/country";
import { convert, normalizeCurrency } from "@/lib/money";
import { getRates } from "@/lib/fx";
import { modelFields, modelsOf } from "@/lib/models";
import { loadModels } from "@/lib/models-db";
import { hasPhoto, NO_PHOTO_MSG } from "@/lib/photos";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { subcategoriesFor } from "@/lib/children-db";
import { getCurrentUser } from "@/lib/auth";
import { requireStaff, requireAdmin } from "@/lib/admin";
import { SOURCE_LABELS } from "@/lib/categories";
import {
  createUploadUrl,
  isAllowedImageUrl,
  deleteImages,
  cacheExternalImage,
} from "@/lib/s3";
import { extractLocation, extractListing, type ListingMeta } from "@/lib/scrape";
import type { SourceSite } from "@prisma/client";
import { snapshotOf, type FindSnapshot } from "@/lib/find-snapshot";
import { parseWords } from "@/lib/sourcing/format";
import { ABROAD_SOURCES } from "@/lib/sourcing/config";
import { SITE_NAME } from "@/lib/site";
import { isCondition, parseCondition } from "@/lib/condition";
import { reportsHideListing } from "@/lib/listing-trust";
import { checkSpam, holdReason, rateLimited, repeatOfOwn, sameTextHit, SPAM_WINDOWS } from "@/lib/spam";

// Shown to paused/banned users when they attempt to contribute.
const BLOCKED_MSG =
  "Your account can't do that right now. If you think this is a mistake, contact support.";

// --- Image uploads ---

export async function requestUploadUrl(
  contentType: string,
  size?: number,
): Promise<{ uploadUrl: string; publicUrl: string } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to upload." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };
  try {
    const { uploadUrl, publicUrl } = await createUploadUrl(contentType, size);
    return { uploadUrl, publicUrl };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Upload failed." };
  }
}

// Pre-fill the submit form by scraping the listing on demand.
export async function fetchListingMeta(
  url: string,
): Promise<ListingMeta | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in first." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };
  if (!/^https?:\/\//.test(url)) return { error: "Enter a valid link first." };
  return extractListing(url);
}

/** A category key the site knows, checked against the table. */
async function validCategory(key: string): Promise<boolean> {
  return !!key && !!(await prisma.category.findUnique({ where: { key }, select: { key: true } }));
}
// MEMBER is set by listing an item, never picked: a find always links to someone else's listing.
const VALID_SOURCES = new Set<string>(Object.keys(SOURCE_LABELS).filter((k) => k !== "MEMBER"));

export type SubmitState = { error?: string } | null;

export async function submitFind(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const user = await getCurrentUser();
  if (!user) return { error: "You must be signed in to submit a find." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };

  const url = String(formData.get("url") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const category = String(formData.get("category") ?? "");
  const sourceSite = String(formData.get("sourceSite") ?? "");
  const priceRaw = String(formData.get("price") ?? "").trim();
  const eraTag = String(formData.get("eraTag") ?? "").trim() || null;
  const condition = parseCondition(formData.get("condition"));
  let location = String(formData.get("location") ?? "").trim().slice(0, 120) || null;
  const expiresRaw = String(formData.get("expiresAt") ?? "").trim();
  let expiresAt: Date | null = null;
  if (expiresRaw) {
    const d = new Date(expiresRaw);
    if (!Number.isNaN(d.getTime())) expiresAt = d;
  }

  if (!url || !/^https?:\/\//.test(url))
    return { error: "Enter a valid link starting with http(s)://" };
  if (title.length < 4) return { error: "Give it a real title." };
  if (description.length < 20)
    return { error: "Add a sentence or two on why it's notable (20+ chars)." };
  if (!(await validCategory(category)))
    return { error: "Pick a category." };
  if (!VALID_SOURCES.has(sourceSite as SourceSite))
    return { error: "Pick a source site." };

  const rates = await getRates();
  const priceCurrency = normalizeCurrency(formData.get("priceCurrency") || "USD", rates);
  if (!priceCurrency) return { error: "Use a 3-letter currency code like USD, EUR or GBP." };
  const priceAmount = priceRaw ? Number(priceRaw) : null;
  if (priceAmount !== null && (Number.isNaN(priceAmount) || priceAmount <= 0))
    return { error: "Enter the asking price as a number." };
  const usd = priceAmount === null ? null : convert(priceAmount, priceCurrency, "USD", rates);
  const price = usd === null ? null : Math.round(usd * 100) / 100;
  if (price !== null && price < 100)
    return { error: `${SITE_NAME} is for items $100 and up.` };

  // Durable hero/gallery images we host (uploaded to our own bucket/CDN).
  const images = formData
    .getAll("images")
    .map(String)
    .filter((u) => isAllowedImageUrl(u))
    .slice(0, 12);

  // Hotlinked images from the source listing — stored as hrefs, not copied.
  // They gracefully disappear in the UI when the source ad goes away.
  const sourceImages = formData
    .getAll("sourceImages")
    .map(String)
    .filter((u) => /^https?:\/\//.test(u))
    .slice(0, 12);

  if (!hasPhoto({ images, sourceImages }))
    return { error: "Add at least one photo, or fetch them from the listing. A find can't be published without one." };

  // No uploaded hero? Cache the first scraped image so the card has a durable
  // face that survives after the source listing dies.
  if (images.length === 0) {
    for (const u of sourceImages) {
      const cached = await cacheExternalImage(u);
      if (cached) {
        images.push(cached);
        break;
      }
    }
  }

  // Dedup on exact URL.
  const dupe = await prisma.find.findFirst({ where: { url } });
  if (dupe) return { error: "That link has already been submitted." };

  // Spam check (config/spam-rules.json). Staff are exempt from the limit; nothing is refused for
  // content: a hit is saved as Pending with the reason, so a moderator sees why it was flagged.
  const staff = user.role === "ADMIN" || user.role === "MODERATOR";
  const now = Date.now();
  const since = (days: number) => new Date(now - days * 86_400_000);
  const [hour, day, own, same] = await Promise.all([
    prisma.find.count({ where: { submittedBy: user.id, createdAt: { gte: new Date(now - 3_600_000) } } }),
    prisma.find.count({ where: { submittedBy: user.id, createdAt: { gte: since(1) } } }),
    prisma.find.findMany({ where: { submittedBy: user.id, createdAt: { gte: since(SPAM_WINDOWS.ownDays) } }, select: { title: true }, take: 500 }),
    prisma.find.findFirst({ where: { description, submittedBy: { not: user.id }, createdAt: { gte: since(SPAM_WINDOWS.sameTextDays) } }, select: { id: true } }),
  ]);
  if (!staff) {
    const limited = rateLimited(hour, day);
    if (limited) return { error: limited };
  }
  const spam = [...checkSpam({ title, description, url })];
  const again = repeatOfOwn(title, own.map((f) => f.title));
  if (again) spam.push(again);
  if (same) spam.push(sameTextHit());
  const hold = holdReason(spam);

  // Fall back to scraping the listing for a location when none was entered.
  if (!location) location = await extractLocation(url);

  const created = await prisma.find.create({
    data: {
      url,
      title,
      description,
      holdReason: hold,
      category: category,
      subcategories: await subcategoriesFor(category, { title, url }),
      sourceSite: sourceSite as SourceSite,
      price,
      priceAmount,
      priceCurrency: priceAmount === null ? null : priceCurrency,
      eraTag,
      condition,
      location,
      country: inferCountry({ place: location, url }),
      expiresAt,
      images,
      sourceImages,
      status: "PENDING",
      origin: "HUMAN",
      submittedBy: user.id,
    },
    select: { id: true },
  });
  if (spam.length)
    await logModeration(
      prisma,
      { id: user.id, username: user.username ?? "user" },
      spam.map((h) => ({ action: "spam_hold" as const, kind: "find" as const, itemId: created.id, url, title, ruleId: h.ruleId, reason: h.reason })),
    );

  revalidatePath("/");
  redirect("/submit?submitted=1");
}

// --- Moderation (staff only) ---

export async function approveFind(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  const featured = formData.get("featured") === "on";
  // The condition picker beside Approve; absent from older forms, so only set when sent.
  const condition = formData.get("condition");
  if (!id) return;

  const find = await prisma.find.findUnique({ where: { id }, select: { images: true, sourceImages: true, kind: true } });
  if (!find) return;
  if (!hasPhoto(find)) redirect(`/admin/finds/${id}/edit?nophoto=1`);

  await prisma.find.update({
    where: { id },
    data: { status: "APPROVED", featured, featuredAt: featured ? new Date() : null, ...(isCondition(condition) ? { condition } : {}) },
  });
  // A listing a moderator looked at after reports is judged: its open reports are closed, so the
  // next two reports (not the old ones) are what would pull it back again.
  if (find.kind === "LISTING") await prisma.flag.updateMany({ where: { findId: id, status: "OPEN" }, data: { status: "RESOLVED" } });

  revalidatePath("/admin", "layout");
  revalidatePath("/");
}

export async function rejectFind(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const f = await prisma.find.update({
    where: { id },
    data: { status: "REJECTED" },
    select: { url: true, title: true, sourceName: true },
  });
  await logModeration(prisma, staff, [{ action: "find_reject", kind: "find", itemId: id, url: f.url, title: f.title, shop: f.sourceName, reason: rejectReason(formData.get("reason")) }]);

  revalidatePath("/admin", "layout");
}

export async function resolveFlag(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  await prisma.flag.update({
    where: { id },
    data: { status: "RESOLVED" },
  });

  revalidatePath("/admin", "layout");
}

// --- Post-publication management (staff only) ---

export async function setFeatured(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  const featured = String(formData.get("featured") ?? "") === "true";
  if (!id) return;

  await prisma.find.update({ where: { id }, data: { featured, featuredAt: featured ? new Date() : null } });
  // Pages read cookies, so they render fresh; nothing to revalidate afterwards.
  if (featured) after(() => describeFeatured(id));
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  revalidatePath(`/finds/${id}`);
}

const VALID_AVAILABILITY = new Set(["AVAILABLE", "SOLD", "EXPIRED"]);

/** Mark a find sold / no-longer-available / available again. Card is kept. */
export async function setAvailability(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  const availability = String(formData.get("availability") ?? "");
  if (!id || !VALID_AVAILABILITY.has(availability)) return;

  // A staff call replaces whatever the listing checker last concluded. Marking
  // a find available again also has it re-checked at the next view or sweep.
  await prisma.find.update({
    where: { id },
    data: {
      availability: availability as never,
      sourceGoneAt: null,
      sourceGoneReason: null,
      ...(availability === "AVAILABLE" ? { sourceCheckedAt: null } : {}),
      ...(availability === "SOLD" ? { featured: false, featuredAt: null } : {}),
    },
  });
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  revalidatePath(`/finds/${id}`);
}

/** Pull a published find back off the site (reversible — sets it to PENDING). */
export async function unpublishFind(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const f = await prisma.find.update({
    where: { id },
    data: { status: "PENDING", featured: false },
    select: { url: true, title: true, sourceName: true },
  });
  await logModeration(prisma, staff, [{ action: "unpublish", kind: "find", itemId: id, url: f.url, title: f.title, shop: f.sourceName, reason: rejectReason(formData.get("reason")) }]);
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  revalidatePath(`/finds/${id}`);

  // From the find's own page, which would now 404: go back where staff came from.
  const back = formData.get("back");
  if (typeof back === "string") redirect(safeBack(back, id));
}

/** A same-site path to return to, never the unpublished find itself. */
function safeBack(raw: string, id: string): string {
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  const path = raw.split(/[?#]/)[0];
  return path === `/finds/${id}` ? "/" : raw;
}

/** Reject several pending finds at once (the pending page's Reject all). */
export async function rejectPendingFinds(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const ids = formData.getAll("id").map(String).filter(Boolean);
  if (ids.length === 0) return;
  const pending = await prisma.find.findMany({
    where: { id: { in: ids }, status: "PENDING" },
    select: { id: true, url: true, title: true, sourceName: true },
  });

  // Only finds still pending: anything approved meanwhile is left alone.
  await prisma.find.updateMany({
    where: { id: { in: pending.map((p) => p.id) }, status: "PENDING" },
    data: { status: "REJECTED" },
  });
  await logModeration(
    prisma,
    staff,
    pending.map((p) => ({ action: "find_reject" as const, kind: "find" as const, itemId: p.id, url: p.url, title: p.title, shop: p.sourceName, reason: rejectReason(formData.get("reason")) })),
    pending.length > 1 ? newBulkId() : undefined,
  );
  revalidatePath("/admin", "layout");
}

/** Permanently delete a find. Comments/votes/flags cascade; images are purged. */
export async function deleteFind(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const find = await prisma.find.findUnique({
    where: { id },
    select: { images: true, url: true, title: true, sourceName: true, revisions: { select: { snapshot: true } } },
  });
  if (!find) return;
  await logModeration(prisma, staff, [{ action: "delete", kind: "find", itemId: id, url: find.url, title: find.title, shop: find.sourceName, reason: rejectReason(formData.get("reason")) }]);

  // Gather every hosted image we ever held for this find — current + history.
  const all = new Set(find.images);
  for (const r of find.revisions) {
    const snap = r.snapshot as { images?: string[] } | null;
    for (const u of snap?.images ?? []) all.add(u);
  }

  await prisma.find.delete({ where: { id } }); // revisions cascade
  await deleteImages([...all]);

  revalidatePath("/admin", "layout");
  revalidatePath("/");
}

// --- Voting ---

export async function voteOnFind(
  findId: string,
  value: 1 | -1,
): Promise<{ score: number; userVote: number } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to vote." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };

  const existing = await prisma.vote.findUnique({
    where: { findId_userId: { findId, userId: user.id } },
  });

  // Clicking the same direction again clears the vote (toggle off).
  const clearing = existing?.value === value;

  await prisma.$transaction(async (tx) => {
    if (clearing) {
      await tx.vote.delete({
        where: { findId_userId: { findId, userId: user.id } },
      });
    } else {
      await tx.vote.upsert({
        where: { findId_userId: { findId, userId: user.id } },
        create: { findId, userId: user.id, value },
        update: { value },
      });
    }

    const agg = await tx.vote.aggregate({
      where: { findId },
      _sum: { value: true },
    });
    await tx.find.update({
      where: { id: findId },
      data: { score: agg._sum.value ?? 0 },
    });
  });

  const agg = await prisma.vote.aggregate({
    where: { findId },
    _sum: { value: true },
  });

  revalidatePath(`/finds/${findId}`);
  revalidatePath("/");
  return { score: agg._sum.value ?? 0, userVote: clearing ? 0 : value };
}

// --- Commenting ---

export type CommentState = { error?: string; ok?: boolean } | null;

export async function addComment(
  _prev: CommentState,
  formData: FormData,
): Promise<CommentState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to comment." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };

  const findId = String(formData.get("findId") ?? "");
  const body = String(formData.get("body") ?? "").trim();
  const parentId = String(formData.get("parentId") ?? "") || null;

  if (!findId) return { error: "Missing find." };
  if (body.length < 2) return { error: "Say a little more." };
  if (body.length > 5000) return { error: "That's too long." };

  // WordPress-style: a user's first comment is held for approval; once they
  // have one approved comment, the rest post immediately.
  const priorApproved = await prisma.comment.count({
    where: { userId: user.id, approved: true },
  });
  const approved = priorApproved > 0;

  await prisma.comment.create({
    data: { findId, userId: user.id, body, parentId, approved },
  });

  revalidatePath(`/finds/${findId}`);
  return {
    ok: true,
    error: approved
      ? undefined
      : "Thanks — your first comment is held for review before it appears.",
  };
}

// --- Flagging ---

const VALID_FLAG_REASONS = new Set([
  "ALREADY_SOLD",
  "NOT_VINTAGE",
  "UNDER_100",
  "SPAM",
  "WRONG_CATEGORY",
  "BROKEN_LINK",
  "OTHER",
  "SCAM",
  "PROHIBITED",
]);

export type FlagState = { error?: string; ok?: boolean } | null;

export async function submitFlag(
  _prev: FlagState,
  formData: FormData,
): Promise<FlagState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to flag a listing." };
  if (user.status !== "ACTIVE") return { error: BLOCKED_MSG };

  const findId = String(formData.get("findId") ?? "");
  const reason = String(formData.get("reason") ?? "");
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 500) || null;

  if (!findId) return { error: "Missing listing." };
  if (!VALID_FLAG_REASONS.has(reason)) return { error: "Pick a reason." };

  // One open flag per user per find — re-flagging is a no-op while it's pending.
  const existing = await prisma.flag.findFirst({
    where: { findId, userId: user.id, status: "OPEN" },
  });
  if (existing) return { ok: true };

  await prisma.flag.create({
    data: {
      findId,
      userId: user.id,
      reason: reason as never,
      notes,
    },
  });

  // A live member listing that enough different members report as a scam, spam or not allowed
  // goes back to Pending, with the reason, until a moderator has looked. Approving it restores it.
  const listing = await prisma.find.findUnique({ where: { id: findId }, select: { kind: true, status: true, title: true } });
  if (listing?.kind === "LISTING" && listing.status === "APPROVED") {
    const open = await prisma.flag.findMany({ where: { findId, status: "OPEN" }, select: { userId: true, reason: true } });
    const verdict = reportsHideListing(open);
    if (verdict.hide) {
      await prisma.find.update({ where: { id: findId }, data: { status: "PENDING", holdReason: verdict.reason } });
      await logModeration(prisma, { id: user.id, username: user.username ?? "user" }, [
        { action: "spam_hold", kind: "find", itemId: findId, url: "", title: listing.title, ruleId: "RPT", reason: verdict.reason ?? "reported" },
      ]);
      revalidatePath("/");
      revalidatePath(`/finds/${findId}`);
    }
  }

  revalidatePath("/admin", "layout");
  return { ok: true };
}

// --- Account management (ADMIN only) ---

const VALID_STATUSES = new Set(["ACTIVE", "PAUSED", "BANNED"]);
const VALID_ROLES = new Set(["USER", "MODERATOR", "ADMIN"]);

export async function setUserStatus(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const userId = String(formData.get("userId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!userId || !VALID_STATUSES.has(status)) return;

  // Can't change your own status — prevents locking yourself out.
  if (userId === admin.id) return;

  await prisma.user.update({
    where: { id: userId },
    data: { status: status as never },
  });
  revalidatePath("/admin/users");
}

export async function setUserRole(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!userId || !VALID_ROLES.has(role)) return;

  // Can't change your own role — prevents accidental self-demotion.
  if (userId === admin.id) return;

  await prisma.user.update({
    where: { id: userId },
    data: { role: role as never },
  });
  revalidatePath("/admin/users");
}

// --- Ingestion / saved searches (ADMIN only) ---

export async function createSavedSearch(formData: FormData): Promise<void> {
  await requireAdmin();
  const query = String(formData.get("query") ?? "").trim().slice(0, 200);
  const source = String(formData.get("source") ?? "");
  const category = String(formData.get("category") ?? "");
  const minPrice = Math.max(100, Number(formData.get("minPrice") ?? 100) || 100);
  const region =
    String(formData.get("region") ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 40) || null;

  if (!query || !VALID_SOURCES.has(source as SourceSite) || !(await validCategory(category)))
    return;
  // Craigslist is regional — it needs a site subdomain.
  if (source === "CRAIGSLIST" && !region) return;

  await prisma.savedSearch.create({
    data: {
      query,
      source: source as SourceSite,
      category: category,
      region,
      minPrice,
      excludeWords: parseWords(String(formData.get("excludeWords") ?? "")),
      boostWords: parseWords(String(formData.get("boostWords") ?? "")),
      international: ABROAD_SOURCES.includes(source) && formData.get("international") === "on",
    },
  });
  revalidatePath("/admin/sources");
}

export async function updateSavedSearch(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const s = id ? await prisma.savedSearch.findUnique({ where: { id } }) : null;
  if (!s) return;
  const query = String(formData.get("query") ?? "").trim().slice(0, 200);
  const category = String(formData.get("category") ?? "");
  if (!query || !(await validCategory(category))) return;
  const region =
    String(formData.get("region") ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 40) || null;
  if (s.source === "CRAIGSLIST" && !region) return;

  await prisma.savedSearch.update({
    where: { id },
    data: {
      query,
      category: category,
      region,
      minPrice: Math.max(100, Number(formData.get("minPrice") ?? 100) || 100),
      excludeWords: parseWords(String(formData.get("excludeWords") ?? "")),
      boostWords: parseWords(String(formData.get("boostWords") ?? "")),
      international: ABROAD_SOURCES.includes(s.source) && formData.get("international") === "on",
    },
  });
  revalidatePath("/admin/sources");
}

export async function toggleSavedSearch(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const s = await prisma.savedSearch.findUnique({ where: { id } });
  if (!s) return;
  await prisma.savedSearch.update({ where: { id }, data: { active: !s.active } });
  revalidatePath("/admin/sources");
}

export async function deleteSavedSearch(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.savedSearch.delete({ where: { id } });
  revalidatePath("/admin/sources");
}

/** Fetch new candidates and top up today's queue (same as the 6:15 AM run). */
export async function runIngestionNow(): Promise<void> {
  await requireAdmin();
  const { runSourcing } = await import("@/lib/sourcing/run");
  await runSourcing();
  revalidatePath("/admin/sources");
  revalidatePath("/admin/queue");
  revalidatePath("/admin", "layout");
}

// --- Editing a find (staff only) ---

export type EditState = { error?: string; ok?: boolean } | null;

export async function updateFind(
  _prev: EditState,
  formData: FormData,
): Promise<EditState> {
  const staff = await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing find." };

  const existing = await prisma.find.findUnique({ where: { id } });
  if (!existing) return { error: "Find not found." };

  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const category = String(formData.get("category") ?? "");
  const sourceSite = existing.kind === "LISTING" ? "MEMBER" : String(formData.get("sourceSite") ?? "");
  const url = String(formData.get("url") ?? "").trim();
  const priceRaw = String(formData.get("price") ?? "").trim();
  const eraTag = String(formData.get("eraTag") ?? "").trim() || null;
  const condition = parseCondition(formData.get("condition"));
  const location =
    String(formData.get("location") ?? "").trim().slice(0, 120) || null;
  const expiresRaw = String(formData.get("expiresAt") ?? "").trim();

  if (title.length < 4) return { error: "Give it a real title." };
  if (description.length < 20)
    return { error: "Description needs to be a bit longer (20+ chars)." };
  if (!(await validCategory(category))) return { error: "Pick a category." };
  if (existing.kind !== "LISTING" && !VALID_SOURCES.has(sourceSite as SourceSite))
    return { error: "Pick a source site." };
  // A member listing has no outside link (the form shows it empty); finds must keep a real one.
  const isListing = existing.kind === "LISTING";
  if (!isListing && !/^https?:\/\//.test(url))
    return { error: "Enter a valid link starting with http(s)://" };

  const rates = await getRates();
  const priceCurrency = normalizeCurrency(formData.get("priceCurrency") || "USD", rates);
  if (!priceCurrency) return { error: "Use a 3-letter currency code like USD, EUR or GBP." };
  const priceAmount = priceRaw ? Number(priceRaw) : null;
  if (priceAmount !== null && (Number.isNaN(priceAmount) || priceAmount <= 0))
    return { error: "Enter the asking price as a number." };
  const usd = priceAmount === null ? null : convert(priceAmount, priceCurrency, "USD", rates);
  const price = usd === null ? null : Math.round(usd * 100) / 100;
  // The $100 floor is for finds; member listings have no minimum.
  if (!isListing && price !== null && price < 100)
    return { error: `${SITE_NAME} is for items $100 and up.` };

  let expiresAt: Date | null = null;
  if (expiresRaw) {
    const d = new Date(expiresRaw);
    if (!Number.isNaN(d.getTime())) expiresAt = d;
  }

  const images = formData
    .getAll("images")
    .map(String)
    .filter((u) => isAllowedImageUrl(u))
    .slice(0, 12);
  const sourceImages = formData
    .getAll("sourceImages")
    .map(String)
    .filter((u) => /^https?:\/\//.test(u))
    .slice(0, 12);

  if (!hasPhoto({ images, sourceImages }))
    return { error: `Keep at least one photo. ${NO_PHOTO_MSG}` };

  // Snapshot the pre-edit state so the change can be undone. Images are kept
  // (not deleted) precisely so a restore can bring them back.
  await prisma.findRevision.create({
    data: {
      findId: id,
      snapshot: snapshotOf(existing),
      editorName: staff.username,
    },
  });
  await pruneRevisions(id);

  await prisma.find.update({
    where: { id },
    data: {
      title,
      description,
      category: category,
      subcategories: await subcategoriesFor(category, { title, url: isListing ? null : url }),
      sourceSite: sourceSite as SourceSite,
      url: isListing ? null : url,
      price,
      priceAmount,
      priceCurrency: priceAmount === null ? null : priceCurrency,
      eraTag,
      condition,
      location,
      // Typed code wins; blank means work it out again from the place and link.
      country: normalizeCountry(formData.get("country")) ?? inferCountry({ place: location, url }),
      ...modelFields(modelsOf(category, title, await loadModels(prisma))),
      expiresAt,
      images,
      sourceImages,
    },
  });

  revalidatePath(`/finds/${id}`);
  revalidatePath(`/admin/finds/${id}/edit`);
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  return { ok: true };
}

// Keep history bounded — retain the most recent 25 revisions per find.
async function pruneRevisions(findId: string): Promise<void> {
  const old = await prisma.findRevision.findMany({
    where: { findId },
    orderBy: { createdAt: "desc" },
    skip: 25,
    select: { id: true },
  });
  if (old.length)
    await prisma.findRevision.deleteMany({
      where: { id: { in: old.map((r) => r.id) } },
    });
}

/** Restore a find to a prior revision. The current state is snapshotted first,
 *  so a restore is itself undoable. */
export async function restoreRevision(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const revisionId = String(formData.get("revisionId") ?? "");
  if (!revisionId) return;

  const rev = await prisma.findRevision.findUnique({ where: { id: revisionId } });
  if (!rev) return;
  const current = await prisma.find.findUnique({ where: { id: rev.findId } });
  if (!current) return;

  const snap = rev.snapshot as unknown as FindSnapshot;
  if (current.status !== "DRAFT" && !hasPhoto({ images: snap.images ?? [], sourceImages: snap.sourceImages ?? [] }))
    redirect(`/admin/finds/${rev.findId}/edit?nophoto=1`);

  await prisma.findRevision.create({
    data: {
      findId: rev.findId,
      snapshot: snapshotOf(current),
      editorName: `${staff.username} (restore)`,
    },
  });
  await pruneRevisions(rev.findId);

  await prisma.find.update({
    where: { id: rev.findId },
    data: {
      title: snap.title,
      description: snap.description,
      url: snap.url,
      category: snap.category,
      subcategories: await subcategoriesFor(snap.category, { title: snap.title, url: snap.url }),
      sourceSite: snap.sourceSite as SourceSite,
      price: snap.price,
      priceAmount: snap.priceAmount ?? snap.price,
      priceCurrency: snap.priceAmount != null ? (snap.priceCurrency ?? null) : snap.price != null ? "USD" : null,
      eraTag: snap.eraTag,
      ...(snap.condition ? { condition: parseCondition(snap.condition) } : {}),
      location: snap.location,
      expiresAt: snap.expiresAt ? new Date(snap.expiresAt) : null,
      availability: snap.availability as never,
      featured: snap.featured,
      images: snap.images,
      sourceImages: snap.sourceImages,
    },
  });

  revalidatePath(`/finds/${rev.findId}`);
  revalidatePath(`/admin/finds/${rev.findId}/edit`);
  revalidatePath("/admin", "layout");
  revalidatePath("/");
}

// --- Rapid cataloguing (staff only) — creates DRAFT finds, photos added later ---

export type QuickAddState =
  | { error?: string; ok?: boolean; title?: string; id?: string }
  | null;

export async function quickAddFind(
  _prev: QuickAddState,
  formData: FormData,
): Promise<QuickAddState> {
  const staff = await requireStaff();

  const title = String(formData.get("title") ?? "").trim();
  const category = String(formData.get("category") ?? "");
  const sourceSite = String(formData.get("sourceSite") ?? "OTHER") || "OTHER";
  const url = String(formData.get("url") ?? "").trim();
  const priceRaw = String(formData.get("price") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const eraTag = String(formData.get("eraTag") ?? "").trim() || null;
  const location =
    String(formData.get("location") ?? "").trim().slice(0, 120) || null;

  if (title.length < 4) return { error: "Title is too short." };
  if (!(await validCategory(category))) return { error: "Pick a category." };
  if (!VALID_SOURCES.has(sourceSite as SourceSite))
    return { error: "Pick a source." };

  const price = priceRaw ? Number(priceRaw) : null;
  if (price !== null && (Number.isNaN(price) || price < 100))
    return { error: "Price must be $100+ (or leave blank)." };

  const find = await prisma.find.create({
    data: {
      title,
      description: description || "Catalogued — details to follow.",
      url: url || "",
      category: category,
      subcategories: await subcategoriesFor(category, { title, url }),
      sourceSite: sourceSite as SourceSite,
      price,
      eraTag,
      location,
      country: inferCountry({ place: location, url }),
      images: [],
      sourceImages: [],
      status: "DRAFT",
      origin: "HUMAN",
      submittedBy: staff.id,
    },
  });

  revalidatePath("/admin/drafts");
  return { ok: true, title, id: find.id };
}

// --- Comment moderation ---

export async function approveComment(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("commentId") ?? "");
  const c = await prisma.comment.update({ where: { id }, data: { approved: true }, select: { findId: true } });
  revalidatePath(`/finds/${c.findId}`);
  revalidatePath("/admin/comments");
}

/** Removes a comment and any replies to it (replies would otherwise be orphaned). */
export async function deleteComment(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("commentId") ?? "");
  const c = await prisma.comment.findUnique({ where: { id }, select: { findId: true } });
  if (!c) return;
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    const kids = await prisma.comment.findMany({ where: { parentId: ids[i] }, select: { id: true } });
    ids.push(...kids.map((k) => k.id));
  }
  await prisma.comment.deleteMany({ where: { id: { in: ids } } });
  revalidatePath(`/finds/${c.findId}`);
  revalidatePath("/admin/comments");
}

/**
 * Generate / Regenerate on the edit page: one model call, admin only. Returns
 * the text for the form and saves nothing; Save on the form keeps it.
 */
export async function generateDescription(findId: string): Promise<{ text: string } | { error: string }> {
  await requireAdmin();
  const draft = await draftDescription(findId).catch(() => null);
  return draft ? { text: draft.text } : { error: "Couldn't write a description just now. Try again, or write one by hand." };
}
