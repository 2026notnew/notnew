import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { effectiveAvailability } from "@/lib/availability";
import { findCardSelect, listable, type FindCardData } from "@/lib/queries";
import { PAGE_LIMIT, WINDOW_DAYS, rankTallies, withFallback, type Collection, type Tally } from "@/lib/collections";

// Public, published, in stock, with a photo: never the viewer's mutes or staff view,
// so one answer serves everybody and can be cached.
const open = { ...listable(false), availability: "AVAILABLE" as const };
/** Ids fetched per list; a few spare because cards past their expiry are dropped at render. */
const TAKE = PAGE_LIMIT + 16;
/** How long a computed list is reused. Nobody waits on the counting queries. */
export const COLLECTION_REVALIDATE_SECONDS = 600;

async function recentIds(): Promise<string[]> {
  const rows = await prisma.find.findMany({ where: open, orderBy: { createdAt: "desc" }, take: TAKE, select: { id: true } });
  return rows.map((r) => r.id);
}

async function computeIds(c: Pick<Collection, "basis">): Promise<{ ids: string[]; thin: boolean }> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  if (c.basis === "new") return { ids: await recentIds(), thin: false };

  if (c.basis === "drops") {
    const rows = await prisma.find.findMany({
      where: { ...open, priceWas: { not: null }, priceDroppedAt: { gte: since } },
      orderBy: { priceDroppedAt: "desc" },
      take: TAKE,
      select: { id: true },
    });
    return withFallback(rows.map((r) => r.id), await recentIds(), TAKE);
  }

  let tallies: Tally[];
  if (c.basis === "comments") {
    const g = await prisma.comment.groupBy({
      by: ["findId"],
      where: { approved: true, createdAt: { gte: since }, find: open },
      _count: { _all: true },
      _max: { createdAt: true },
      orderBy: { _count: { findId: "desc" } },
      take: 200,
    });
    tallies = g.map((r) => ({ id: r.findId, n: r._count._all, last: r._max.createdAt ?? since }));
  } else {
    // Upvotes only: a downvote does not cancel what collectors liked, and a find with
    // more thumbs-down than up would not want to sit on a favorites page anyway.
    const g = await prisma.vote.groupBy({
      by: ["findId"],
      where: { value: 1, createdAt: { gte: since }, find: open },
      _count: { _all: true },
      _max: { createdAt: true },
      orderBy: { _count: { findId: "desc" } },
      take: 200,
    });
    const net = await prisma.find.findMany({ where: { id: { in: g.map((r) => r.findId) }, score: { gt: 0 } }, select: { id: true } });
    const ok = new Set(net.map((r) => r.id));
    tallies = g.filter((r) => ok.has(r.findId)).map((r) => ({ id: r.findId, n: r._count._all, last: r._max.createdAt ?? since }));
  }
  return withFallback(rankTallies(tallies), await recentIds(), TAKE);
}

/** The ordered ids for a collection, cached (ids only: Dates do not survive the cache). */
const cachedIds = unstable_cache(
  async (basis: Collection["basis"]) => computeIds({ basis }),
  ["collection-ids"],
  { revalidate: COLLECTION_REVALIDATE_SECONDS, tags: ["collections"] },
);

/** Cards for a collection, in rank order, freshly read so a find that just sold drops out. */
export async function getCollection(c: Collection): Promise<{ finds: FindCardData[]; thin: boolean }> {
  const { ids, thin } = await cachedIds(c.basis);
  const rows = await prisma.find.findMany({ where: { id: { in: ids }, ...open }, select: findCardSelect });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const finds = ids
    .map((id) => byId.get(id))
    .filter((f): f is NonNullable<typeof f> => !!f && effectiveAvailability(f) === "AVAILABLE")
    .slice(0, PAGE_LIMIT);
  return { finds: finds as FindCardData[], thin };
}
