import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkFindNow } from "@/lib/ingest/check";

/**
 * Background listing check for a find page someone is looking at (called by
 * <LiveStatus> after the page has rendered, so no visitor waits on it). Asks the
 * source at most once per LISTING_VIEW_CHECK_MINUTES per find and answers with
 * the find's availability afterwards. Bots get the stored state and trigger nothing.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const ua = req.headers.get("user-agent") ?? "";
  const human = !!ua && !/bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python-requests|headless/i.test(ua);
  if (human) await checkFindNow(id, { windowMin: Number(process.env.LISTING_VIEW_CHECK_MINUTES ?? 15), maxWaitMs: 25_000 });
  const find = await prisma.find.findUnique({ where: { id }, select: { availability: true, status: true } });
  if (!find || (find.status !== "APPROVED" && find.status !== "PENDING")) return Response.json({ availability: "AVAILABLE" });
  return Response.json({ availability: find.availability }, { headers: { "Cache-Control": "no-store" } });
}
