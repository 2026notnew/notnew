/**
 * Turn one received email into a message on the site. The sender must be the member the reply
 * address was made for (their account address), the reply address must carry a valid signature,
 * and the text goes through the same message guard as anything typed on the site. Returns what
 * to do with the stored email: delete it (posted, or refused for good) or keep it to retry.
 */
import type { PrismaClient } from "@prisma/client";
import type { InboundMail } from "./inbound";
import { stripQuotedReply } from "./inbound";
import { checkMessage, messageRateLimited } from "./guard";
import { parseReplyAddress } from "./reply-address";
import { logModeration } from "@/lib/moderation-log";

export type InboundOutcome =
  | { status: "posted"; messageId: string; held: boolean }
  | { status: "rejected"; reason: string }
  | { status: "retry"; reason: string };

const norm = (s: string) => s.trim().toLowerCase();

export async function handleInboundReply(db: PrismaClient, mail: InboundMail, relay: (messageId: string) => Promise<void>): Promise<InboundOutcome> {
  try {
    const target = mail.to.map((a) => parseReplyAddress(a)).find((t) => t !== null);
    if (!target) return { status: "rejected", reason: "no valid reply address" };

    const already = await db.message.findUnique({ where: { inboundId: mail.messageId }, select: { id: true } });
    if (already) return { status: "posted", messageId: already.id, held: false };

    const [user, conv] = await Promise.all([
      db.user.findUnique({ where: { id: target.recipientId }, select: { id: true, email: true, username: true, status: true, role: true } }),
      db.conversation.findUnique({ where: { id: target.conversationId }, select: { id: true, buyerId: true, sellerId: true, blockedById: true } }),
    ]);
    if (!user || !conv) return { status: "rejected", reason: "unknown conversation or member" };
    if (conv.buyerId !== user.id && conv.sellerId !== user.id) return { status: "rejected", reason: "member is not in this conversation" };
    if (norm(mail.from) !== norm(user.email)) return { status: "rejected", reason: "sender is not the member's account address" };
    if (user.status !== "ACTIVE") return { status: "rejected", reason: "account is not active" };
    if (conv.blockedById) return { status: "rejected", reason: "conversation is closed" };

    const text = stripQuotedReply(mail.text);
    const checked = checkMessage(text);
    if (!checked.ok) return { status: "rejected", reason: checked.error };

    const staff = user.role === "ADMIN" || user.role === "MODERATOR";
    if (!staff) {
      const lastHour = await db.message.count({ where: { senderId: user.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
      if (messageRateLimited(0, lastHour)) return { status: "rejected", reason: "over the hourly message limit" };
    }

    const m = await db.message.create({
      data: { conversationId: conv.id, senderId: user.id, body: text, via: "EMAIL", heldReason: checked.hold, inboundId: mail.messageId },
      select: { id: true },
    });
    await db.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: new Date() } });
    if (checked.hold) {
      await logModeration(db, { id: user.id, username: user.username ?? "user" }, [
        { action: "spam_hold", kind: "find", itemId: m.id, url: "", title: `message in ${conv.id}`, ruleId: checked.hold.slice(0, 2), reason: checked.hold },
      ]);
    } else {
      await relay(m.id);
    }
    return { status: "posted", messageId: m.id, held: !!checked.hold };
  } catch (e) {
    return { status: "retry", reason: e instanceof Error ? e.message : String(e) };
  }
}
