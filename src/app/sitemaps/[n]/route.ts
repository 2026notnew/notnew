import { publicKinds } from "@/lib/member-listings";
import { prisma } from "@/lib/prisma";
import { getCategories } from "@/lib/categories-db";
import { categoryPath } from "@/lib/categories";
import { findPath, topCategorySlug } from "@/lib/find-path";
import { SITE_URL } from "@/lib/seo";
import { SITEMAP_CHUNK, urlsetXml } from "@/lib/sitemap";
import { COLLECTIONS, collectionPath } from "@/lib/collections";
import { effectiveAvailability } from "@/lib/availability";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ n: string }> }) {
  const n = Number((await ctx.params).n);
  if (!Number.isInteger(n) || n < 0) return new Response("Not found", { status: 404 });
  const headers = { "Content-Type": "application/xml; charset=utf-8" };
  const all = await getCategories();

  if (n === 0) {
    const pages = ["/", "/categories", "/about"].map((p) => ({ loc: `${SITE_URL}${p === "/" ? "" : p}` }));
    const cats = all.map((c) => ({ loc: `${SITE_URL}${categoryPath(all, c.key)}` }));
    const collections = COLLECTIONS.map((c) => ({ loc: `${SITE_URL}${collectionPath(c)}` }));
    return new Response(urlsetXml([...pages, ...collections, ...cats]), { headers });
  }

  // Stable order by id, so a page of finds does not shift when others change.
  const rows = await prisma.find.findMany({
    where: { status: "APPROVED", hasPhoto: true, ...publicKinds() },
    orderBy: { id: "asc" },
    skip: (n - 1) * SITEMAP_CHUNK,
    take: SITEMAP_CHUNK,
    select: { id: true, title: true, category: true, updatedAt: true, availability: true, expiresAt: true },
  });
  if (!rows.length) return new Response("Not found", { status: 404 });
  // Sold and ended finds stay up as a record but are not offered to crawlers.
  const live = rows.filter((f) => effectiveAvailability(f) === "AVAILABLE");
  return new Response(
    urlsetXml(live.map((f) => ({ loc: `${SITE_URL}${findPath(topCategorySlug(all, f.category), f)}`, lastmod: f.updatedAt }))),
    { headers },
  );
}
