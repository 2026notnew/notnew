import { after, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkFindNow, checkFindOnView, isStaleCheck } from "@/lib/ingest/check";

/**
 * Click-through to a find's original listing. A redirect can't be both instant and
 * catch a sold item, so it depends on how fresh our last check is:
 *  - checked within the last 6 hours: redirect at once; a background check
 *    (at most every 15 min per find) still runs after the response;
 *  - older than that: ask the source first, waiting at most 1 s
 *    (LISTING_CLICK_WAIT_MS). Sold: this visitor lands on the find page with the
 *    Too Late banner. Slow, blocked or failed: redirected anyway, and the check
 *    finishes afterwards.
 * Bots, previews and prefetches never wait and never trigger a check.
 */
const FRESH_MS = 6 * 3_600_000;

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
    if (!isStaleCheck(find.sourceCheckedAt, FRESH_MS)) {
      after(() => checkFindOnView(id));
    } else {
      const { state, pending } = await checkFindNow(id, { windowMin: 2 });
      // Let a check that outlasted the wait finish after the redirect.
      after(() => pending);
      if (state === "gone") return Response.redirect(new URL(`/finds/${id}`, req.url), 302);
    }
  }
  return new Response(null, {
    status: 302,
    headers: { Location: find.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
