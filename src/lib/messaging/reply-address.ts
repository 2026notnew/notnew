/**
 * Reply-by-email addressing. Each relayed email carries a Reply-To that names the thread.
 * With MESSAGE_REPLY_DOMAIN set (reply.notnew.com, received by SES) the address is
 * `r-<token>@reply.notnew.com`; without it, the older plus-address form on the sender's own
 * mailbox (`hello+<token>@notnew.com`) is used. The token names the conversation and who the
 * email was sent to, and is signed so a reply address cannot be forged or guessed.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { messageSender } from "./mail";
import { mailAddresses } from "@/lib/mail/addresses";

const MAC_LEN = 12;
const PREFIX = "r-";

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

/** `r-<token>@reply.notnew.com` when a reply domain is set, else `hello+<token>@notnew.com`. */
export function replyAddress(conversationId: string, recipientId: string, base = messageSender()): string {
  const token = replyToken(conversationId, recipientId);
  const domain = mailAddresses().replyDomain;
  if (domain) return `${PREFIX}${token}@${domain}`;
  const [local, host] = base.split("@");
  return `${local}+${token}@${host}`;
}

function checkToken(tag: string | null | undefined): { conversationId: string; recipientId: string } | null {
  const parts = tag?.split("-");
  if (!parts || parts.length !== 3) return null;
  const [conversationId, recipientId, given] = parts;
  if (!conversationId || !recipientId || given.length !== MAC_LEN) return null;
  const want = mac(conversationId, recipientId);
  return timingSafeEqual(Buffer.from(given), Buffer.from(want)) ? { conversationId, recipientId } : null;
}

/** Who a reply is for and which thread it belongs to; null if the address is not one of ours or was altered. */
export function parseReplyAddress(address: string, base = messageSender()): { conversationId: string; recipientId: string } | null {
  const m = address.trim().toLowerCase().match(/<?([^<>\s@]+)@([^<>\s@]+)>?$/);
  if (!m) return null;
  const domain = mailAddresses().replyDomain?.toLowerCase();
  if (domain && m[2] === domain) return m[1].startsWith(PREFIX) ? checkToken(m[1].slice(PREFIX.length)) : null;
  const [baseLocal, baseDomain] = base.toLowerCase().split("@");
  if (m[2] !== baseDomain) return null;
  return checkToken(m[1].startsWith(`${baseLocal}+`) ? m[1].slice(baseLocal.length + 1) : null);
}
