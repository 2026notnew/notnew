import { prisma } from "@/lib/prisma";
import { effectiveAvailability } from "@/lib/availability";
import { HOT_CANDIDATES, rankHot } from "@/lib/hot";


const findCardSelect = {
  id: true,
  url: true,
  title: true,
  description: true,
  price: true,
  sourceSite: true,
  sourceName: true,
  images: true,
  sourceImages: true,
  category: true,
  categoryRef: { select: { slug: true, label: true } },
  subcategories: true,
  eraTag: true,
  location: true,
  availability: true,
  expiresAt: true,
  featured: true,
  score: true,
  createdAt: true,
} as const;

export async function getFeaturedFinds(limit = 4) {
  return prisma.find.findMany({
    where: { status: "APPROVED", featured: true },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: findCardSelect,
  });
}

/**
 * Front-page Hot Finds: the most recent approved finds, ranked by votes decayed
 * with age, with every sold or expired find after every available one
 * (src/lib/hot.ts).
 */
export async function getHotFinds(limit = 24) {
  const recent = await prisma.find.findMany({
    where: { status: "APPROVED" },
    orderBy: { createdAt: "desc" },
    take: HOT_CANDIDATES,
    select: findCardSelect,
  });
  return rankHot(recent, (f) => effectiveAvailability(f) === "AVAILABLE", new Date(), limit);
}

/** Finds in a category or anything nested under it (keys), or tagged with one of those children (slugs). */
export async function getFindsInCategory(keys: string[], slugs: string[], limit = 48) {
  return prisma.find.findMany({
    where: {
      status: "APPROVED",
      OR: [{ category: { in: keys } }, ...(slugs.length ? [{ subcategories: { hasSome: slugs } }] : [])],
    },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: findCardSelect,
  });
}

export type FindCardData = Awaited<ReturnType<typeof getHotFinds>>[number];
