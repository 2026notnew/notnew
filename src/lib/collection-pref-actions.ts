"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { collectionBySlug } from "@/lib/collections";

/**
 * Star or mute a live collection (form fields: slug, state = FAVORITE | MUTED).
 * Pressing the state a collection already has clears it; pressing the other one
 * switches it, so a collection is never both (as with categories).
 */
export async function toggleCollectionPref(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const slug = String(formData.get("slug") ?? "");
  const state = String(formData.get("state") ?? "");
  if (!collectionBySlug(slug) || (state !== "FAVORITE" && state !== "MUTED")) return;
  const id = { userId_slug: { userId: user.id, slug } };
  const existing = await prisma.collectionPref.findUnique({ where: id });
  if (existing?.state === state) await prisma.collectionPref.delete({ where: id });
  else await prisma.collectionPref.upsert({ where: id, create: { userId: user.id, slug, state }, update: { state } });
  revalidatePath("/", "layout");
}
