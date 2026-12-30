"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAllowedImageUrl } from "@/lib/s3";
import { memberListingsEnabled } from "@/lib/member-listings";
import { validateListing, usernameLooksLikeEmail, materialChange, MAX_LISTING_PHOTOS } from "@/lib/listing-form";
import { snapshotOf } from "@/lib/find-snapshot";
import { getRates } from "@/lib/fx";
import { convert, normalizeCurrency } from "@/lib/money";
import { inferCountry } from "@/lib/country";
import { subcategoriesFor } from "@/lib/children-db";
import { moderate } from "@/lib/sourcing/moderate";
import { checkSpam, holdReason, rateLimited, repeatOfOwn, sameTextHit, SPAM_WINDOWS } from "@/lib/spam";
import { logModeration } from "@/lib/moderation-log";
import { newSellerLimit } from "@/lib/listing-trust";

export type ListingState = { error?: string } | null;

/** A member lists their own item. Saved as Pending; the usual queue and rules decide. */
export async function submitListing(_prev: ListingState, formData: FormData): Promise<ListingState> {
  const user = await getCurrentUser();
  if (!user) return { error: "You must be signed in to list an item." };
  const staff = user.role === "ADMIN" || user.role === "MODERATOR";
  if (!memberListingsEnabled() && !staff) return { error: "Listing your own items isn't open yet." };
  if (user.status !== "ACTIVE") return { error: "Your account can't do that right now. If you think this is a mistake, contact support." };
  if (usernameLooksLikeEmail(user.username, user.email))
    return { error: "Your public name is still the start of your email address. Pick a username in your account settings first, then come back." };

  const category = String(formData.get("category") ?? "");
  const images = formData.getAll("images").map(String).filter((u) => isAllowedImageUrl(u)).slice(0, MAX_LISTING_PHOTOS + 1);
  const checked = validateListing({
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    category,
    priceRaw: String(formData.get("price") ?? ""),
    condition: String(formData.get("condition") ?? ""),
    location: String(formData.get("location") ?? ""),
    delivery: String(formData.get("delivery") ?? ""),
    bestOffer: formData.get("bestOffer") === "on",
    owns: formData.get("owns") === "on",
    images,
  });
  if ("error" in checked) return checked;
  const v = checked.value;
  if (!(await prisma.category.findUnique({ where: { key: v.category }, select: { key: true } })))
    return { error: "Pick a category." };

  const rates = await getRates();
  const currency = normalizeCurrency(formData.get("priceCurrency") || "USD", rates);
  if (!currency) return { error: "Use a 3-letter currency code like USD, EUR or GBP." };
  const usd = convert(v.priceAmount, currency, "USD", rates);
  const price = usd === null ? null : Math.round(usd * 100) / 100;

  // The importer's block and review rules apply here too (guns, Nazi-era, and so on).
  const verdict = moderate({ title: v.title, category: v.category, sellerText: v.description });
  if (verdict?.action === "block")
    return { error: `That kind of item can't be listed here (${verdict.name}). If you think this is a mistake, contact support.` };

  const now = Date.now();
  const [hour, day, own, same] = await Promise.all([
    prisma.find.count({ where: { submittedBy: user.id, createdAt: { gte: new Date(now - 3_600_000) } } }),
    prisma.find.count({ where: { submittedBy: user.id, createdAt: { gte: new Date(now - 86_400_000) } } }),
    prisma.find.findMany({ where: { submittedBy: user.id, createdAt: { gte: new Date(now - SPAM_WINDOWS.ownDays * 86_400_000) } }, select: { title: true }, take: 500 }),
    prisma.find.findFirst({ where: { description: v.description, submittedBy: { not: user.id }, createdAt: { gte: new Date(now - SPAM_WINDOWS.sameTextDays * 86_400_000) } }, select: { id: true } }),
  ]);
  if (!staff) {
    const limited = rateLimited(hour, day);
    if (limited) return { error: limited };
    // A seller with no listing that has stood for a week is held to the new-seller limits.
    const [active, oldest] = await Promise.all([
      prisma.find.count({ where: { kind: "LISTING", submittedBy: user.id, OR: [{ status: "PENDING" }, { status: "APPROVED", availability: "AVAILABLE" }] } }),
      prisma.find.findFirst({ where: { kind: "LISTING", submittedBy: user.id, status: "APPROVED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    const tooMany = newSellerLimit({ active, today: day, oldestApproved: oldest?.createdAt ?? null });
    if (tooMany) return { error: tooMany };
  }
  const spam = [...checkSpam({ title: v.title, description: v.description, url: null })];
  const again = repeatOfOwn(v.title, own.map((f) => f.title));
  if (again) spam.push(again);
  if (same) spam.push(sameTextHit());
  const hold = [holdReason(spam), verdict ? verdict.reason : null].filter(Boolean).join("; ").slice(0, 280) || null;

  const created = await prisma.find.create({
    data: {
      kind: "LISTING",
      sourceSite: "MEMBER",
      url: null,
      title: v.title,
      description: v.description,
      holdReason: hold,
      category: v.category,
      subcategories: await subcategoriesFor(v.category, { title: v.title, url: null }),
      price,
      priceAmount: v.priceAmount,
      priceCurrency: currency,
      condition: v.condition,
      location: v.location,
      country: inferCountry({ place: v.location }),
      delivery: v.delivery,
      bestOffer: v.bestOffer,
      images: v.images,
      sourceImages: [],
      status: "PENDING",
      origin: "HUMAN",
      submittedBy: user.id,
    },
    select: { id: true },
  });
  const flagged = [...spam.map((h) => ({ ruleId: h.ruleId, reason: h.reason })), ...(verdict ? [{ ruleId: verdict.ruleId, reason: verdict.reason }] : [])];
  if (flagged.length)
    await logModeration(
      prisma,
      { id: user.id, username: user.username ?? "user" },
      flagged.map((h) => ({ action: "spam_hold" as const, kind: "find" as const, itemId: created.id, url: "", title: v.title, ruleId: h.ruleId, reason: h.reason })),
    );

  revalidatePath("/");
  redirect("/submit?type=listing&submitted=1");
}

// --- A member's own listings: mark sold, take down, edit ---

/** The member's own listing, or null. Staff use the admin pages instead. */
async function ownListing(id: string) {
  const user = await getCurrentUser();
  if (!user || user.status !== "ACTIVE") return null;
  const find = await prisma.find.findFirst({ where: { id, kind: "LISTING", submittedBy: user.id } });
  return find ? { user, find } : null;
}

function refresh(id: string) {
  revalidatePath("/account/listings");
  revalidatePath(`/finds/${id}`);
  revalidatePath("/");
}

/** "Mark sold": the listing stays up as a record ("Too late") and leaves the sitemap. */
export async function markListingSold(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  const own = await ownListing(id);
  if (!own) return;
  await prisma.find.update({ where: { id }, data: { availability: "SOLD", soldAt: new Date(), featured: false, featuredAt: null } });
  refresh(id);
}

/** Back on sale (it didn't sell after all, or a buyer fell through). */
export async function markListingAvailable(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  const own = await ownListing(id);
  if (!own) return;
  await prisma.find.update({ where: { id }, data: { availability: "AVAILABLE", soldAt: null } });
  refresh(id);
}

/** Take it off sale without calling it sold. The page stays as "No longer available". */
export async function takeDownListing(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  const own = await ownListing(id);
  if (!own) return;
  await prisma.find.update({ where: { id }, data: { availability: "EXPIRED", soldAt: null, featured: false, featuredAt: null } });
  refresh(id);
}

/**
 * Edit your own listing. Price, offers, condition, place and delivery change at once; a new
 * title, write-up, category or photo set sends a live listing back to the queue.
 */
export async function updateListing(_prev: ListingState, formData: FormData): Promise<ListingState> {
  const id = String(formData.get("id") ?? "");
  const own = await ownListing(id);
  if (!own) return { error: "That listing isn't yours, or your account can't edit right now." };
  const { find, user } = own;

  const category = String(formData.get("category") ?? "");
  const images = formData.getAll("images").map(String).filter((u) => isAllowedImageUrl(u)).slice(0, MAX_LISTING_PHOTOS + 1);
  const checked = validateListing({
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    category,
    priceRaw: String(formData.get("price") ?? ""),
    condition: String(formData.get("condition") ?? ""),
    location: String(formData.get("location") ?? ""),
    delivery: String(formData.get("delivery") ?? ""),
    bestOffer: formData.get("bestOffer") === "on",
    owns: true,
    images,
  });
  if ("error" in checked) return checked;
  const v = checked.value;
  if (!(await prisma.category.findUnique({ where: { key: v.category }, select: { key: true } }))) return { error: "Pick a category." };

  const rates = await getRates();
  const currency = normalizeCurrency(formData.get("priceCurrency") || "USD", rates);
  if (!currency) return { error: "Use a 3-letter currency code like USD, EUR or GBP." };
  const usd = convert(v.priceAmount, currency, "USD", rates);

  const material = materialChange(find, v);
  let hold = find.holdReason;
  if (material) {
    const verdict = moderate({ title: v.title, category: v.category, sellerText: v.description });
    if (verdict?.action === "block") return { error: `That kind of item can't be listed here (${verdict.name}).` };
    const spam = checkSpam({ title: v.title, description: v.description, url: null });
    hold = [holdReason(spam), verdict?.reason ?? null].filter(Boolean).join("; ").slice(0, 280) || null;
  }

  await prisma.findRevision.create({ data: { findId: id, snapshot: snapshotOf(find), editorName: user.username } });
  await prisma.find.update({
    where: { id },
    data: {
      title: v.title,
      description: v.description,
      category: v.category,
      subcategories: await subcategoriesFor(v.category, { title: v.title, url: null }),
      price: usd === null ? null : Math.round(usd * 100) / 100,
      priceAmount: v.priceAmount,
      priceCurrency: currency,
      condition: v.condition,
      location: v.location,
      country: inferCountry({ place: v.location }),
      delivery: v.delivery,
      bestOffer: v.bestOffer,
      images: v.images,
      holdReason: hold,
      // A live listing whose text or photos changed waits for a moderator again.
      ...(material && find.status === "APPROVED" ? { status: "PENDING" as const } : {}),
    },
  });
  refresh(id);
  redirect(`/account/listings?saved=${material && find.status === "APPROVED" ? "review" : "1"}`);
}
