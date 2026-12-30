import { publicKinds } from "@/lib/member-listings";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/seo";
import { SITEMAP_CHUNK, sitemapIndexXml } from "@/lib/sitemap";

// Dynamic on purpose: new finds appear without a rebuild.
export const dynamic = "force-dynamic";

/** The sitemap index: sitemaps/0 holds the site's pages and categories, then one file per SITEMAP_CHUNK finds. */
export async function GET() {
  const finds = await prisma.find.count({ where: { status: "APPROVED", hasPhoto: true, ...publicKinds() } });
  const files = 1 + Math.ceil(finds / SITEMAP_CHUNK);
  return new Response(sitemapIndexXml(SITE_URL, files), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
