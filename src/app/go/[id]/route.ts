import { after, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkFindOnView } from "@/lib/ingest/check";

/**
 * Click-through to a find's original listing. Always redirects at once: nobody waits
 * on a check. The find page (<LiveStatus>) has already asked the source when the
 * visitor opened it, so the answer is usually fresh by the time they click. A click
 * also starts a background check after the response (at most every 15 min per find),
 * which protects the next visitor. Bots, previews and prefetches trigger nothing.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const find = await prisma.find.findUnique({
    where: { id },
    select: { url: true, status: true, sourceCheckedAt: true },
  });
  // Drafts and rejected finds aren't public, so their source links aren't either.
  if (!find || !find.url || !/^https?:\/\//i.test(find.url) || (find.status !== "APPROVED" && find.status !== "PENDING")) {
    return Response.redirect(new URL(`/finds/${id}`, req.url), 302);
  }
  // Crawlers and link previewers follow /go too; they must not trigger a re-check of the seller's page.
  const ua = req.headers.get("user-agent") ?? "";
  const prefetch = req.headers.has("purpose") || req.headers.has("next-router-prefetch") || req.headers.get("sec-purpose")?.includes("prefetch");
  if (!prefetch && ua && !/bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python-requests|headless/i.test(ua)) {
    after(() => checkFindOnView(id));
  }
  return new Response(null, {
    status: 302,
    headers: { Location: find.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
