import { after, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkFindOnView } from "@/lib/ingest/check";

/**
 * Click-through to a find's original listing. Redirects at once; the listing
 * check runs after the response, so the click is never slowed. If the source
 * says the item is sold or gone, the find is marked Too Late and its page
 * stays up.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const find = await prisma.find.findUnique({
    where: { id },
    select: { url: true, status: true },
  });
  // Drafts and rejected finds aren't public, so their source links aren't either.
  if (!find || !/^https?:\/\//i.test(find.url) || (find.status !== "APPROVED" && find.status !== "PENDING")) {
    return Response.redirect(new URL(`/finds/${id}`, req.url), 302);
  }
  after(() => checkFindOnView(id));
  return new Response(null, {
    status: 302,
    headers: { Location: find.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
