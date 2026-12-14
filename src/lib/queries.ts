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
  if (!favoriteKeys.length) {
    return {
      featured: pickFeatured(featured, rankHot(recent, live, now, recent.length), (f) => live(f) && f.hasPhoto, 4),
      hot: variedHot(recent, live, now, 24),
    };
  }
  // The newest 300 can all be one import's worth of other categories, so the
  // favorites and related categories get their own recent candidates.
  const scope = favoriteScope(await prisma.category.findMany({ select: { key: true, parentKey: true, slug: true } }), favoriteKeys, RELATED.related);
  const inScope = (sc: { keys: Set<string>; slugs: Set<string> }) =>
    prisma.find.findMany({
      where: { ...listable(staff), OR: [{ category: { in: [...sc.keys] } }, ...(sc.slugs.size ? [{ subcategories: { hasSome: [...sc.slugs] } }] : [])] },
      orderBy: { createdAt: "desc" },
      take: HOT_CANDIDATES,
      select: findCardSelect,
    });
  const [fav, rel] = await Promise.all([inScope(scope.fav), scope.rel.keys.size ? inScope(scope.rel) : Promise.resolve([])]);
  const seen = new Set<string>();
  const pool = [...recent, ...fav, ...rel].filter((f) => !seen.has(f.id) && seen.add(f.id));
  return {
    featured: pickFeatured(featured, rankHot(recent, live, now, recent.length), (f) => live(f) && f.hasPhoto, 4),
    hot: variedHotFor(pool, live, scope, now, 24),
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
export async function getFindsInCategory(keys: string[], slugs: string[], limit = 48, staff = false, model: string | null = null, style: string | null = null) {
  return prisma.find.findMany({
    where: {
      ...listable(staff),
      OR: [{ category: { in: keys } }, ...(slugs.length ? [{ subcategories: { hasSome: slugs } }] : [])],
      ...(model ? { model } : {}),
      ...(style ? { styles: { has: style } } : {}),
    },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: findCardSelect,
  });
}

export type FindCardData = Awaited<ReturnType<typeof getHotFinds>>[number];

/** Model chips for a maker category: its models with at least `min` listable finds, in list order. */
export async function modelChips(categoryKey: string, staff = false, min = 2) {
  const [models, counts] = await Promise.all([
    prisma.categoryModel.findMany({ where: { categoryKey }, orderBy: { position: "asc" }, select: { slug: true, label: true } }),
    prisma.find.groupBy({ by: ["model"], where: { ...listable(staff), category: categoryKey, model: { not: null } }, _count: true }),
  ]);
  const n = new Map(counts.map((c) => [c.model, c._count]));
  return models.map((m) => ({ ...m, count: n.get(m.slug) ?? 0 })).filter((m) => m.count >= min);
}

/** Style chips for a Design page: styles with at least `min` listable finds under these categories. */
export async function styleChips(keys: string[], staff = false, min = 2) {
  const { STYLE_CONFIG } = await import("./styles");
  const rows = await prisma.find.findMany({ where: { ...listable(staff), category: { in: keys }, NOT: { styles: { isEmpty: true } } }, select: { styles: true } });
  const n = new Map<string, number>();
  for (const r of rows) for (const s of r.styles) n.set(s, (n.get(s) ?? 0) + 1);
  return STYLE_CONFIG.styles.map((s) => ({ slug: s.slug, label: s.label, count: n.get(s.slug) ?? 0 })).filter((s) => s.count >= min);
}
