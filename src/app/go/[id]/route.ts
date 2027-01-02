import { after, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkFindNow } from "@/lib/ingest/check";

/**
 * Click-through to a find's original listing. Before sending the visitor out it
 * asks the source whether the listing is still up, waiting at most
 * LISTING_CLICK_WAIT_MS (2 s). If the source says it's sold or gone, the find is
 * marked Too Late and this visitor lands on the find's page with the banner
 * instead of a dead listing. A slow, blocked or failed check never holds the
 * click: the visitor goes on to the listing, and the check finishes afterwards.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const find = await prisma.find.findUnique({
    where: { id },
    select: { url: true, status: true },
  });
  // Drafts and rejected finds aren't public, so their source links aren't either.
  if (!find || !find.url || !/^https?:\/\//i.test(find.url) || (find.status !== "APPROVED" && find.status !== "PENDING")) {
    return Response.redirect(new URL(`/finds/${id}`, req.url), 302);
  }
  // Crawlers and link previewers follow /go too; they must not trigger a re-check of the seller's page.
  const ua = req.headers.get("user-agent") ?? "";
  const prefetch = req.headers.has("purpose") || req.headers.has("next-router-prefetch") || req.headers.get("sec-purpose")?.includes("prefetch");
  if (!prefetch && ua && !/bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python-requests|headless/i.test(ua)) {
    const { state, pending } = await checkFindNow(id);
    // Let a check that outlasted the wait finish after the redirect.
    after(() => pending);
    if (state === "gone") return Response.redirect(new URL(`/finds/${id}`, req.url), 302);
  }
  return new Response(null, {
    status: 302,
    headers: { Location: find.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
