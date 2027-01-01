/** Email the person a new message is for, and record what happened. Used by the site and by the reply poller. */
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { relayEmail } from "@/lib/messaging/relay";
import { hasRealMailProvider } from "@/lib/mail/provider";
import { mailAddresses } from "@/lib/mail/addresses";
import { SITE_NAME } from "@/lib/site";
import { SITE_URL } from "@/lib/seo";

/** The unsubscribe token for a member's message emails, made on first use. */
async function messageToken(userId: string): Promise<string> {
  const pref = await prisma.userPreference.findUnique({ where: { userId }, select: { messageToken: true } });
  if (pref?.messageToken) return pref.messageToken;
  const token = randomBytes(18).toString("base64url");
  await prisma.userPreference.upsert({ where: { userId }, create: { userId, messageToken: token }, update: { messageToken: token } });
  return token;
}

/** Email the person a message is for, and record what happened. Never throws. */
export async function relayMessage(messageId: string): Promise<void> {
  try {
    const m = await prisma.message.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        body: true,
        sender: { select: { id: true, username: true } },
        conversation: { select: { id: true, buyerId: true, sellerId: true, find: { select: { title: true } }, buyer: { select: { id: true, email: true, username: true } }, seller: { select: { id: true, email: true, username: true } } } },
      },
    });
    if (!m) return;
    const c = m.conversation;
    const to = m.sender.id === c.buyerId ? c.seller : c.buyer;
    const pref = await prisma.userPreference.findUnique({ where: { userId: to.id }, select: { emailMessages: true } });
    const token = await messageToken(to.id);
    const r = await relayEmail({
      siteName: SITE_NAME,
      conversationId: c.id,
      recipient: { id: to.id, email: to.email, emailMessages: pref?.emailMessages ?? true },
      senderName: m.sender.username,
      listingTitle: c.find.title,
      threadUrl: `${SITE_URL}/account/messages/${c.id}`,
      settingsUrl: `${SITE_URL}/account`,
      unsubscribeUrl: `${SITE_URL}/messages/off?t=${encodeURIComponent(token)}`,
      body: m.body,
      // Reply-by-email needs the reply domain set and the poller running (scripts/poll-replies.ts); otherwise the email points at the site.
      replyByEmail: process.env.MESSAGE_REPLY_BY_EMAIL === "1" && !!mailAddresses().replyDomain && hasRealMailProvider(),
    });
    await prisma.message.update({ where: { id: m.id }, data: { emailStatus: r.status, emailedAt: r.status === "sent" || r.status === "preview" ? new Date() : null } });
  } catch {
    // The message is saved and on the site; a failed email never loses it.
  }
}
