import { prisma } from "@/lib/prisma";

/** The approved suggestions, oldest first: the list Claude works through. */
export async function approvedFeedback() {
  const rows = await prisma.feedback.findMany({
    where: { status: "APPROVED" },
    orderBy: { reviewedAt: "asc" },
    include: { user: { select: { username: true } } },
  });
  return rows.map((f) => ({
    id: f.id,
    suggestion: f.body,
    note: f.note,
    page: f.page,
    from: f.user?.username ?? null,
    submittedAt: f.createdAt.toISOString(),
    approvedAt: f.reviewedAt?.toISOString() ?? null,
  }));
}
