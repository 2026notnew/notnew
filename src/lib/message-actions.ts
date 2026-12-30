"use server";

import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { requireStaff } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { memberListingsEnabled } from "@/lib/member-listings";
import { checkMessage, messageRateLimited } from "@/lib/messaging/guard";
import { relayEmail } from "@/lib/messaging/relay";
import { hasRealMailProvider } from "@/lib/messaging/mail";
import { SITE_NAME } from "@/lib/site";
import { SITE_URL } from "@/lib/seo";
import { submitFlag } from "@/lib/actions";
import { logModeration } from "@/lib/moderation-log";

export type SendState = { error?: string; ok?: boolean } | null;

const BLOCKED = "Your account can't do that right now. If you think this is a mistake, contact support.";

/** The unsubscribe token for a member's message emails, made on first use. */
async function messageToken(userId: string): Promise<string> {
  const pref = await prisma.userPreference.findUnique({ where: { userId }, select: { messageToken: true } });
  if (pref?.messageToken) return pref.messageToken;
  const token = randomBytes(18).toString("base64url");
  await prisma.userPreference.upsert({ where: { userId }, create: { userId, messageToken: token }, update: { messageToken: token } });
  return token;
}

/** Email the person a message is for, and record what happened. Never throws. */
async function relayMessage(messageId: string): Promise<void> {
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
      // Replies by email need the inbox poller; until one exists the email points at the site.
      replyByEmail: process.env.MESSAGE_REPLY_BY_EMAIL === "1" && hasRealMailProvider(),
    });
    await prisma.message.update({ where: { id: m.id }, data: { emailStatus: r.status, emailedAt: r.status === "sent" || r.status === "preview" ? new Date() : null } });
  } catch {
    // The message is saved and on the site; a failed email never loses it.
  }
}

/**
 * Send a message: with `findId` it starts (or continues) the buyer's thread about a listing;
 * with `conversationId` it replies in a thread the member is part of.
 */
export async function sendMessage(_prev: SendState, formData: FormData): Promise<SendState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to send a message." };
  const staff = user.role === "ADMIN" || user.role === "MODERATOR";
  if (!memberListingsEnabled() && !staff) return { error: "Messages aren't open yet." };
  if (user.status !== "ACTIVE") return { error: BLOCKED };

  const checked = checkMessage(String(formData.get("body") ?? ""));
  if (!checked.ok) return { error: checked.error };
  const body = String(formData.get("body") ?? "").trim();

  const conversationId = String(formData.get("conversationId") ?? "");
  const findId = String(formData.get("findId") ?? "");
  let convId = conversationId;
  let started = false;

  const now = Date.now();
  const [threadsToday, lastHour] = await Promise.all([
    prisma.conversation.count({ where: { buyerId: user.id, createdAt: { gte: new Date(now - 86_400_000) } } }),
    prisma.message.count({ where: { senderId: user.id, createdAt: { gte: new Date(now - 3_600_000) } } }),
  ]);
  const limited = staff ? null : messageRateLimited(threadsToday, lastHour);
  if (limited) return { error: limited };

  if (conversationId) {
    const c = await prisma.conversation.findFirst({ where: { id: conversationId, OR: [{ buyerId: user.id }, { sellerId: user.id }] }, select: { id: true, blockedById: true } });
    if (!c) return { error: "That conversation isn't yours." };
    if (c.blockedById) return { error: "This conversation is closed." };
  } else {
    const find = await prisma.find.findFirst({ where: { id: findId, kind: "LISTING", status: "APPROVED" }, select: { id: true, submittedBy: true, availability: true } });
    if (!find) return { error: "That listing isn't available." };
    if (find.submittedBy === user.id) return { error: "That's your own listing." };
    if (find.availability !== "AVAILABLE") return { error: "This listing is no longer available." };
    const existing = await prisma.conversation.findUnique({ where: { findId_buyerId: { findId, buyerId: user.id } }, select: { id: true, blockedById: true } });
    if (existing?.blockedById) return { error: "This conversation is closed." };
    const seller = await prisma.user.findUnique({ where: { id: find.submittedBy }, select: { status: true } });
    if (seller?.status !== "ACTIVE") return { error: "This listing is no longer available." };
    const c = existing ?? (await prisma.conversation.create({ data: { findId, buyerId: user.id, sellerId: find.submittedBy }, select: { id: true, blockedById: true } }));
    convId = c.id;
    started = !existing;
  }

  const m = await prisma.message.create({
    data: { conversationId: convId, senderId: user.id, body, heldReason: checked.hold },
    select: { id: true },
  });
  await prisma.conversation.update({ where: { id: convId }, data: { lastMessageAt: new Date() } });
  if (checked.hold)
    await logModeration(prisma, { id: user.id, username: user.username ?? "user" }, [
      { action: "spam_hold", kind: "find", itemId: m.id, url: "", title: `message in ${convId}`, ruleId: checked.hold.slice(0, 2), reason: checked.hold },
    ]);
  else after(() => relayMessage(m.id));

  revalidatePath("/account/messages");
  if (started || findId) redirect(`/account/messages/${convId}${checked.hold ? "?held=1" : ""}`);
  revalidatePath(`/account/messages/${convId}`);
  return { ok: true };
}

/** Close a conversation: neither person can send more. Only the one who closed it can reopen it. */
export async function blockConversation(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = String(formData.get("id") ?? "");
  if (!user || !id) return;
  await prisma.conversation.updateMany({ where: { id, blockedById: null, OR: [{ buyerId: user.id }, { sellerId: user.id }] }, data: { blockedById: user.id } });
  revalidatePath(`/account/messages/${id}`);
}

export async function unblockConversation(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = String(formData.get("id") ?? "");
  if (!user || !id) return;
  await prisma.conversation.updateMany({ where: { id, blockedById: user.id }, data: { blockedById: null } });
  revalidatePath(`/account/messages/${id}`);
}

/** Report the other person from a thread: it becomes a scam report on the listing, handled like any other. */
export async function reportConversation(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = String(formData.get("id") ?? "");
  if (!user || !id) return;
  const c = await prisma.conversation.findFirst({ where: { id, OR: [{ buyerId: user.id }, { sellerId: user.id }] }, select: { findId: true } });
  if (!c) return;
  const fd = new FormData();
  fd.set("findId", c.findId);
  fd.set("reason", "SCAM");
  fd.set("notes", "Reported from a message thread.");
  await submitFlag(null, fd);
  await prisma.conversation.updateMany({ where: { id, blockedById: null }, data: { blockedById: user.id } });
  revalidatePath(`/account/messages/${id}`);
  redirect(`/account/messages/${id}?reported=1`);
}

/** Turn message emails on or off from the Account page. */
export async function saveMessageEmail(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const on = formData.get("emailMessages") === "on";
  await prisma.userPreference.upsert({ where: { userId: user.id }, create: { userId: user.id, emailMessages: on }, update: { emailMessages: on } });
  revalidatePath("/account");
}

// --- Staff: messages held by the guard ---

export async function releaseMessage(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const m = await prisma.message.update({ where: { id }, data: { heldReason: null }, select: { conversationId: true } });
  after(() => relayMessage(id));
  revalidatePath("/admin/messages");
  revalidatePath(`/account/messages/${m.conversationId}`);
}

export async function deleteHeldMessage(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.message.deleteMany({ where: { id, heldReason: { not: null } } });
  revalidatePath("/admin/messages");
}
