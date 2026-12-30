import { prisma } from "../prisma";

/** Messages waiting for this member: sent by the other person, not held, not yet opened. */
export async function unreadCount(userId: string): Promise<number> {
  return prisma.message.count({
    where: {
      readAt: null,
      heldReason: null,
      senderId: { not: userId },
      conversation: { OR: [{ buyerId: userId }, { sellerId: userId }] },
    },
  });
}

/** This member's threads, newest activity first, each with its last message and unread count. */
export async function threadsFor(userId: string) {
  const rows = await prisma.conversation.findMany({
    where: { OR: [{ buyerId: userId }, { sellerId: userId }] },
    orderBy: { lastMessageAt: "desc" },
    take: 200,
    select: {
      id: true,
      lastMessageAt: true,
      buyerId: true,
      blockedById: true,
      find: { select: { id: true, title: true, images: true, availability: true } },
      buyer: { select: { username: true } },
      seller: { select: { username: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, senderId: true, heldReason: true } },
    },
  });
  const unread = await prisma.message.groupBy({
    by: ["conversationId"],
    where: { readAt: null, heldReason: null, senderId: { not: userId }, conversationId: { in: rows.map((r) => r.id) } },
    _count: { _all: true },
  });
  const counts = new Map(unread.map((u) => [u.conversationId, u._count._all]));
  return rows.map((r) => ({ ...r, unread: counts.get(r.id) ?? 0 }));
}

/** One thread, only for someone in it. What the other person has not yet been allowed to see (held) is left out. */
export async function threadFor(userId: string, id: string) {
  const c = await prisma.conversation.findFirst({
    where: { id, OR: [{ buyerId: userId }, { sellerId: userId }] },
    select: {
      id: true,
      buyerId: true,
      sellerId: true,
      blockedById: true,
      find: { select: { id: true, title: true, images: true, category: true, availability: true, status: true, priceAmount: true, priceCurrency: true } },
      buyer: { select: { username: true } },
      seller: { select: { username: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        where: { OR: [{ senderId: userId }, { heldReason: null }] },
        select: { id: true, body: true, senderId: true, createdAt: true, heldReason: true, via: true },
      },
    },
  });
  return c;
}

/** Mark what the other person sent as read. */
export async function markRead(userId: string, conversationId: string): Promise<void> {
  await prisma.message.updateMany({
    where: { conversationId, senderId: { not: userId }, readAt: null, heldReason: null },
    data: { readAt: new Date() },
  });
}
