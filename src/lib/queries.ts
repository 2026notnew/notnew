import { prisma } from "@/lib/prisma";
import { effectiveAvailability } from "@/lib/availability";
import { HOT_CANDIDATES, favoriteScope, pickFeatured, rankHot, variedHot, variedHotFor } from "@/lib/hot";
import RELATED from "../../config/related-categories.json";


const findCardSelect = {
  id: true,
  url: true,
  title: true,
  description: true,
  price: true,
  priceAmount: true,
  priceCurrency: true,
  sourceSite: true,
  sourceName: true,
  country: true,
  images: true,
  sourceImages: true,
  hasPhoto: true,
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

/** Public lists show only finds with a photo; staff see all (flagged on the card). */
export const listable = (staff = false) => ({ status: "APPROVED" as const, ...(staff ? {} : { hasPhoto: true }) });

/**
 * Home page: Featured (a random pick each load, src/lib/hot.ts pickFeatured)
 * and Hot Finds (ranked, varied, lightly shuffled: variedHot). Never cached.
 */
export async function getHomeFinds(staff = false, favoriteKeys: readonly string[] = []) {
  const [featured, recent] = await Promise.all([
    prisma.find.findMany({
      where: { status: "APPROVED", hasPhoto: true, featured: true },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: findCardSelect,
    }),
    prisma.find.findMany({
      where: listable(staff),
      orderBy: { createdAt: "desc" },
      take: HOT_CANDIDATES,
      select: findCardSelect,
    }),
  ]);
  const live = (f: { availability: FindCardData["availability"]; expiresAt: Date | null }) =>
    effectiveAvailability(f) === "AVAILABLE";
  const now = new Date();
  return {
    featured: pickFeatured(featured, rankHot(recent, live, now, recent.length), (f) => live(f) && f.hasPhoto, 4),
    hot: favoriteKeys.length
      ? variedHotFor(recent, live, favoriteScope(await prisma.category.findMany({ select: { key: true, parentKey: true, slug: true } }), favoriteKeys, RELATED.related), now, 24)
      : variedHot(recent, live, now, 24),
  };
}

/**
 * Front-page Hot Finds: the most recent approved finds, ranked by votes decayed
 * with age, with every sold or expired find after every available one
 * (src/lib/hot.ts).
 */
export async function getHotFinds(limit = 24, staff = false) {
  const recent = await prisma.find.findMany({
    where: listable(staff),
    orderBy: { createdAt: "desc" },
    take: HOT_CANDIDATES,
    select: findCardSelect,
  });
  return variedHot(recent, (f) => effectiveAvailability(f) === "AVAILABLE", new Date(), limit);
}

/** Finds in a category or anything nested under it (keys), or tagged with one of those children (slugs). */
export async function getFindsInCategory(keys: string[], slugs: string[], limit = 48, staff = false) {
  return prisma.find.findMany({
    where: {
      ...listable(staff),
      OR: [{ category: { in: keys } }, ...(slugs.length ? [{ subcategories: { hasSome: slugs } }] : [])],
    },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: findCardSelect,
  });
}

export type FindCardData = Awaited<ReturnType<typeof getHotFinds>>[number];
