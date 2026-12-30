/**
 * Reply-by-email addressing. Each relayed email carries Reply-To
 * `2026notnew+<token>@gmail.com`; Gmail delivers plus-addresses to the base mailbox, so one
 * inbox serves every thread. The token names the conversation and who the email was sent to,
 * and is signed so a reply address cannot be forged or guessed.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { messageSender } from "./mail";

const MAC_LEN = 12;

function secret(): string {
  const s = process.env.MESSAGE_TOKEN_SECRET;
  if (!s || s.length < 16) throw new Error("MESSAGE_TOKEN_SECRET must be set (16+ characters) to build reply addresses");
  return s;
}

const mac = (conversationId: string, recipientId: string) =>
  createHmac("sha256", secret()).update(`${conversationId}.${recipientId}`).digest("hex").slice(0, MAC_LEN);

/** The token for one conversation and the person an email is going to. */
export function replyToken(conversationId: string, recipientId: string): string {
  return `${conversationId}-${recipientId}-${mac(conversationId, recipientId)}`;
}

/** `2026notnew+<token>@gmail.com` */
export function replyAddress(conversationId: string, recipientId: string, base = messageSender()): string {
  const [local, domain] = base.split("@");
  return `${local}+${replyToken(conversationId, recipientId)}@${domain}`;
}

/** Who a reply is from and which thread it belongs to; null if the address is not one of ours or was altered. */
export function parseReplyAddress(address: string, base = messageSender()): { conversationId: string; recipientId: string } | null {
  const m = address.trim().toLowerCase().match(/<?([^<>\s@]+)@([^<>\s@]+)>?$/);
  if (!m) return null;
  const [baseLocal, baseDomain] = base.toLowerCase().split("@");
  if (m[2] !== baseDomain) return null;
  const tag = m[1].startsWith(`${baseLocal}+`) ? m[1].slice(baseLocal.length + 1) : null;
  const parts = tag?.split("-");
  if (!parts || parts.length !== 3) return null;
  const [conversationId, recipientId, given] = parts;
  if (!conversationId || !recipientId || given.length !== MAC_LEN) return null;
  const want = mac(conversationId, recipientId);
  return timingSafeEqual(Buffer.from(given), Buffer.from(want)) ? { conversationId, recipientId } : null;
}
