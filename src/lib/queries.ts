import { publicKinds } from "@/lib/member-listings";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { LIVE_FIRST, effectiveAvailability, liveFirst } from "@/lib/availability";
import { HOT_CANDIDATES, favoriteScope, variedHot, variedHotFor } from "@/lib/hot";
import type { ConditionKey } from "@/lib/condition";
import RELATED from "../../config/related-categories.json";
import { rankAlike } from "@/lib/similar";


export const findCardSelect = {
  id: true,
  url: true,
  title: true,
  description: true,
  price: true,
  priceAmount: true,
  priceCurrency: true,
  priceWas: true,
  priceDroppedAt: true,
  sourceSite: true,
  kind: true,
  bestOffer: true,
  sourceName: true,
  country: true,
  images: true,
  sourceImages: true,
  hasPhoto: true,
  category: true,
  categoryRef: { select: { slug: true, label: true } },
  subcategories: true,
  eraTag: true,
  condition: true,
  location: true,
  availability: true,
  expiresAt: true,
  featured: true,
  score: true,
  createdAt: true,
} as const;

/** Public lists show only finds with a photo; staff see all (flagged on the card). */
export const listable = (staff = false) => ({ status: "APPROVED" as const, ...(staff ? {} : { hasPhoto: true }), ...publicKinds(staff) });

/**
 * Home page: Featured (six random featured finds still for sale) and Hot
 * Finds (ranked, varied, shuffled: variedHot). Both change on every load.
 */
/** Hero plus five: fills the three-column grid. */
const FEATURED_ROW = 6;

/**
 * The Featured row is a fresh random six on every load, drawn from the 50
 * most recently featured finds still for sale, so the same picks don't sit
 * there until something newer is featured. The first is the hero.
 */
function rotateFeatured<T>(live: T[], rand: () => number = Math.random): T[] {
  const out = [...live];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.slice(0, FEATURED_ROW);
}

/** `hide` leaves out the viewer's muted categories (muteFilter in src/lib/prefs.ts). */
export async function getHomeFinds(staff = false, favoriteKeys: readonly string[] = [], hide: Prisma.FindWhereInput = {}) {
  const [featured, recent] = await Promise.all([
    prisma.find.findMany({
      where: { status: "APPROVED", hasPhoto: true, featured: true, availability: "AVAILABLE", ...publicKinds(), ...hide },
      orderBy: [{ featuredAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 50,
      select: findCardSelect,
    }),
    prisma.find.findMany({
      where: { ...listable(staff), ...hide },
      orderBy: { createdAt: "desc" },
      take: HOT_CANDIDATES,
      select: findCardSelect,
    }),
  ]);
  const live = (f: { availability: FindCardData["availability"]; expiresAt: Date | null }) =>
    effectiveAvailability(f) === "AVAILABLE";
  const now = new Date();
  // Hot Finds never repeats a find already shown in the Featured row above it.
  const featuredRow = rotateFeatured(featured.filter(live));
  const inRow = new Set(featuredRow.map((f) => f.id));
  const notFeatured = <T extends { id: string }>(rows: T[]) => rows.filter((f) => !inRow.has(f.id));
  if (!favoriteKeys.length) {
    return {
      featured: featuredRow,
      hot: variedHot(notFeatured(recent), live, now, 24),
    };
  }
  // The newest 300 can all be one import's worth of other categories, so the
  // favorites and related categories get their own recent candidates.
  const scope = favoriteScope(await prisma.category.findMany({ select: { key: true, parentKey: true, slug: true } }), favoriteKeys, RELATED.related);
  const inScope = (sc: { keys: Set<string>; slugs: Set<string> }) =>
    prisma.find.findMany({
      where: { ...listable(staff), ...hide, OR: [{ category: { in: [...sc.keys] } }, { alsoIn: { some: { categoryKey: { in: [...sc.keys] } } } }, ...(sc.slugs.size ? [{ subcategories: { hasSome: [...sc.slugs] } }] : [])] },
      orderBy: { createdAt: "desc" },
      take: HOT_CANDIDATES,
      select: findCardSelect,
    });
  const [fav, rel] = await Promise.all([inScope(scope.fav), scope.rel.keys.size ? inScope(scope.rel) : Promise.resolve([])]);
  const seen = new Set<string>();
  const pool = notFeatured([...recent, ...fav, ...rel]).filter((f) => !seen.has(f.id) && seen.add(f.id));
  return {
    featured: featuredRow,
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

/** Finds in a category or anything nested under it (keys), as primary or second category, or tagged with one of those children (slugs). */
export async function getFindsInCategory(
  keys: string[],
  slugs: string[],
  limit = 48,
  staff = false,
  model: string[] = [],
  style: string[] = [],
  hide: Prisma.FindWhereInput = {},
  sort: "best" | "newest" | "price-asc" | "price-desc" = "best",
  skip = 0,
) {
  const where: Prisma.FindWhereInput = {
    ...listable(staff),
    ...hide,
    OR: [{ category: { in: keys } }, { alsoIn: { some: { categoryKey: { in: keys } } } }, ...(slugs.length ? [{ subcategories: { hasSome: slugs } }] : [])],
    ...(model.length ? { models: { hasSome: model } } : {}),
    ...(style.length ? { styles: { hasSome: style } } : {}),
  };
  // Live finds lead whatever the sort; gone ones trail.
  const order: Record<typeof sort, Prisma.FindOrderByWithRelationInput[]> = {
    best: [LIVE_FIRST, { score: "desc" }, { createdAt: "desc" }],
    newest: [LIVE_FIRST, { createdAt: "desc" }],
    "price-asc": [LIVE_FIRST, { price: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    "price-desc": [LIVE_FIRST, { price: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  };
  const [finds, total] = await Promise.all([
    prisma.find.findMany({ where, orderBy: [...order[sort], { id: "asc" }], take: limit, skip, select: findCardSelect }),
    prisma.find.count({ where }),
  ]);
  return { finds: liveFirst(finds), total };
}

export type FindCardData = Awaited<ReturnType<typeof getHotFinds>>[number];

/**
 * Model chips for a maker category: its models with at least `min` listable finds, in list order.
 * Counted over the same finds the page lists (keys, slugs: see getFindsInCategory), so a chip's number is what a click shows.
 * The chips shown don't change as others are picked; their counts follow the chosen styles.
 */
export async function modelChips(categoryKey: string, keys: string[], slugs: string[], staff = false, min = 2, style: string[] = []) {
  const where: Prisma.FindWhereInput = {
    ...listable(staff),
    OR: [{ category: { in: keys } }, { alsoIn: { some: { categoryKey: { in: keys } } } }, { subcategories: { hasSome: slugs } }],
    NOT: { models: { isEmpty: true } },
  };
  const [models, rows] = await Promise.all([
    prisma.categoryModel.findMany({ where: { categoryKey }, orderBy: { position: "asc" }, select: { slug: true, label: true, filterGroup: true } }),
    prisma.find.findMany({ where, select: { models: true, styles: true } }),
  ]);
  // A find with several models counts once under each.
  const total = new Map<string, number>();
  const n = new Map<string, number>();
  for (const r of rows) {
    const counted = !style.length || r.styles.some((s) => style.includes(s));
    for (const m of r.models) {
      total.set(m, (total.get(m) ?? 0) + 1);
      if (counted) n.set(m, (n.get(m) ?? 0) + 1);
    }
  }
  return models.filter((m) => (total.get(m.slug) ?? 0) >= min).map((m) => ({ ...m, count: n.get(m.slug) ?? 0 }));
}

/**
 * Style chips for a Design page: styles with at least `min` listable finds under these categories.
 * Counts follow the chosen models.
 */
export async function styleChips(keys: string[], staff = false, min = 2, model: string[] = []) {
  const { STYLE_CONFIG } = await import("./styles");
  const where = { ...listable(staff), category: { in: keys }, NOT: { styles: { isEmpty: true } } };
  const rows = await prisma.find.findMany({ where, select: { styles: true, models: true } });
  const total = new Map<string, number>();
  const n = new Map<string, number>();
  for (const r of rows) {
    const counted = !model.length || r.models.some((m) => model.includes(m));
    for (const s of r.styles) {
      total.set(s, (total.get(s) ?? 0) + 1);
      if (counted) n.set(s, (n.get(s) ?? 0) + 1);
    }
  }
  return STYLE_CONFIG.styles.filter((s) => (total.get(s.slug) ?? 0) >= min).map((s) => ({ slug: s.slug, label: s.label, count: n.get(s.slug) ?? 0 }));
}

const SEARCH_POOL = 600;

/**
 * How many results the search has in each category, ignoring the category choice,
 * by each find's own (primary) category. Words, region, condition, price and place all count.
 */
export async function searchCategoryCounts(
  f: Parameters<typeof searchFinds>[0],
  origin: { lat: number; lng: number; km: number } | null,
  minUsd: number | null,
  maxUsd: number | null,
  staff = false,
): Promise<Map<string, number>> {
  const { where } = await searchWhere(f, null, origin, minUsd, maxUsd, staff, []);
  const rows = await prisma.find.groupBy({ by: ["category"], where, _count: { _all: true } });
  return new Map(rows.map((r) => [r.category, r._count._all]));
}

async function searchWhere(
  f: { words: string[]; countries: string[] | null; conditions?: ConditionKey[] | null; models?: string[]; styles?: string[]; sort: "relevant" | "nearest" | "newest" | "price-asc" | "price-desc" },
  cats: { keys: string[]; slugs: string[] } | null,
  origin: { lat: number; lng: number; km: number } | null,
  minUsd: number | null,
  maxUsd: number | null,
  staff = false,
  // Extra conditions, for the new-finds email: only recent finds it hasn't sent.
  extra: Prisma.FindWhereInput[] = [],
) {
  const price = minUsd !== null || maxUsd !== null ? { price: { ...(minUsd !== null ? { gte: minUsd } : {}), ...(maxUsd !== null ? { lte: maxUsd } : {}) } } : {};
  // Distance first, in SQL: the ids within range and how far each is.
  const km = new Map<string, number>();
  if (origin) {
    const near = await prisma.$queryRaw<{ id: string; km: number }[]>`
      SELECT id, km FROM (
        SELECT id, 2 * 6371 * asin(sqrt(
          power(sin(radians(lat - ${origin.lat}) / 2), 2) +
          cos(radians(${origin.lat})) * cos(radians(lat)) * power(sin(radians(lng - ${origin.lng}) / 2), 2)
        )) AS km
        FROM "Find" WHERE lat IS NOT NULL AND lng IS NOT NULL
      ) d WHERE km <= ${origin.km}`;
    for (const r of near) km.set(r.id, r.km);
  }
  const where = {
    ...listable(staff),
    ...(origin ? { id: { in: [...km.keys()] } } : {}),
    ...(f.countries ? { country: { in: f.countries } } : {}),
    ...(f.conditions ? { condition: { in: f.conditions } } : {}),
    ...(f.models?.length ? { models: { hasSome: f.models } } : {}),
    ...(f.styles?.length ? { styles: { hasSome: f.styles } } : {}),
    ...price,
    AND: [
      ...extra,
      ...(cats ? [{ OR: [{ category: { in: cats.keys } }, { alsoIn: { some: { categoryKey: { in: cats.keys } } } }, { subcategories: { hasSome: cats.slugs } }] }] : []),
      ...f.words.map((w) => ({
      OR: [
        { title: { contains: w, mode: "insensitive" as const } },
        { description: { contains: w, mode: "insensitive" as const } },
        { sourceName: { contains: w, mode: "insensitive" as const } },
      ],
    })),
    ],
  };
  return { where, km };
}

/**
 * Finds for /search. Every word must appear in the title, description or
 * shop name. Region and price filters drop finds whose country or price is
 * unknown. minUsd/maxUsd are already in dollars (Find.price).
 */
export async function searchFinds(
  f: { words: string[]; countries: string[] | null; conditions?: ConditionKey[] | null; models?: string[]; styles?: string[]; sort: "relevant" | "nearest" | "newest" | "price-asc" | "price-desc" },
  cats: { keys: string[]; slugs: string[] } | null,
  origin: { lat: number; lng: number; km: number } | null,
  minUsd: number | null,
  maxUsd: number | null,
  staff = false,
  limit = 96,
  // Extra conditions, for the new-finds email: only recent finds it hasn't sent.
  extra: Prisma.FindWhereInput[] = [],
) {
  const { where, km } = await searchWhere(f, cats, origin, minUsd, maxUsd, staff, extra);
  const orderBy =
    f.sort === "price-asc" ? [LIVE_FIRST, { price: { sort: "asc" as const, nulls: "last" as const } }, { createdAt: "desc" as const }]
    : f.sort === "price-desc" ? [LIVE_FIRST, { price: { sort: "desc" as const, nulls: "last" as const } }, { createdAt: "desc" as const }]
    : f.sort === "newest" ? [LIVE_FIRST, { createdAt: "desc" as const }]
    : [LIVE_FIRST, { score: "desc" as const }, { createdAt: "desc" as const }];
  const pooled = (f.sort === "relevant" && f.words.length > 0) || (f.sort === "nearest" && !!origin);
  const [total, rows] = await Promise.all([
    prisma.find.count({ where }),
    prisma.find.findMany({ where, orderBy, take: pooled ? Math.max(SEARCH_POOL, km.size) : limit, select: findCardSelect }),
  ]);
  if (f.sort === "nearest" && origin) {
    return { total, km, finds: liveFirst(rows.sort((a, b) => km.get(a.id)! - km.get(b.id)!)).slice(0, limit) };
  }
  if (f.sort !== "relevant" || !f.words.length) return { total, km, finds: liveFirst(rows) };
  // Words in the title count for more than words only in the description.
  const hits = (t: string) => f.words.reduce((n, w) => n + (t.toLowerCase().includes(w) ? 1 : 0), 0);
  const ranked = rows
    .map((r, i) => ({ r, k: hits(r.title) * 1000 - i }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.r);
  return { total, km, finds: liveFirst(ranked).slice(0, limit) };
}

/**
 * Up to n available finds most like this one (src/lib/similar.ts), from its
 * own category and second categories, widening to the parent's branch when
 * that's too few.
 */
export async function moreLikeThis(
  find: { id: string; title: string; category: string; model: string | null; styles: string[]; subcategories: string[]; eraTag: string | null; price: number | null; score: number },
  all: { key: string; parentKey: string | null }[],
  n = 6,
  hide: Prisma.FindWhereInput = {},
) {
  const live = { ...listable(false), availability: "AVAILABLE" as const, sourceGoneAt: null, id: { not: find.id }, ...hide };
  const extra = { model: true, styles: true } as const;
  const near = await prisma.find.findMany({
    where: { ...live, OR: [{ category: find.category }, { alsoIn: { some: { categoryKey: find.category } } }] },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: 120,
    select: { ...findCardSelect, ...extra },
  });
  let pool = near;
  const parent = all.find((c) => c.key === find.category)?.parentKey;
  if (near.length < n * 2 && parent) {
    const branch = [parent, ...all.filter((c) => c.parentKey === parent).map((c) => c.key)];
    const wider = await prisma.find.findMany({
      where: { ...live, category: { in: branch.filter((k) => k !== find.category) } },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      take: 60,
      select: { ...findCardSelect, ...extra },
    });
    pool = [...near, ...wider];
  }
  return rankAlike(find, pool, n);
}
