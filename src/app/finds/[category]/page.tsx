import { notFound, permanentRedirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCategories } from "@/lib/categories-db";
import { findPath, topCategorySlug } from "@/lib/find-path";

/**
 * The bare /finds/<id> address (alerts, moderation lists, the click-through's
 * fallback) redirects to the find's canonical address. A slug that has the id
 * at its end but no category in front also lands here; the id is all it needs.
 */
export default async function FindByIdPage({ params }: { params: Promise<{ category: string }> }) {
  const raw = (await params).category;
  const id = /^c[a-z0-9]{24}$/.exec(raw)?.[0] ?? /-(c[a-z0-9]{24})$/.exec(raw)?.[1];
  const find = id ? await prisma.find.findUnique({ where: { id }, select: { id: true, title: true, category: true } }) : null;
  if (!find) notFound();
  permanentRedirect(findPath(topCategorySlug(await getCategories(), find.category), find));
}
