/**
 * Turn one new message into the email that goes to the person it is for. Pure except for
 * the provider call, so the wording and addressing are testable. Nobody's real address is
 * shown to the other side: replies come back through a signed reply address.
 */
import { assertSender, messageSender, type MailProvider, type OutboundMail } from "./mail";
import { getMailProvider } from "@/lib/mail/provider";
import { SuppressedError } from "@/lib/mail/suppression";
import { replyAddress } from "./reply-address";
import { REPLY_MARKER } from "./inbound";

export type RelayInput = {
  siteName: string;
  conversationId: string;
  recipient: { id: string; email: string; emailMessages: boolean };
  senderName: string; // the member's public username
  listingTitle: string;
  threadUrl: string; // absolute, on the site
  settingsUrl: string;
  unsubscribeUrl: string;
  body: string;
  /** Reply-by-email only works once an inbox is being read; until then the email points at the site. */
  replyByEmail: boolean;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildRelayEmail(i: RelayInput): OutboundMail {
  const from = messageSender();
  const subject = `${i.senderName} sent you a message about “${i.listingTitle.slice(0, 80)}”`;
  const safety = `${i.siteName} never handles payment. Don't send money to anyone you haven't met or can't check, and be wary of anyone who asks you to move off the site or pay in gift cards or crypto.`;
  const how = i.replyByEmail ? "Reply to this email, or open the conversation on the site." : "Open the conversation on the site to reply.";
  const text = [
    ...(i.replyByEmail ? [REPLY_MARKER, ""] : []),
    `${i.senderName} wrote about “${i.listingTitle}”:`,
    "",
    i.body,
    "",
    how,
    i.threadUrl,
    "",
    safety,
    "",
    `Change message emails: ${i.settingsUrl}`,
    `Turn them off: ${i.unsubscribeUrl}`,
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#18181b;max-width:560px;margin:0 auto;padding:16px">
${i.replyByEmail ? `<p style="color:#a1a1aa;font-size:12px;margin:0 0 12px">${esc(REPLY_MARKER)}</p>` : ""}
<p><strong>${esc(i.senderName)}</strong> wrote about <a href="${esc(i.threadUrl)}">${esc(i.listingTitle)}</a>:</p>
<blockquote style="margin:12px 0;padding:8px 12px;border-left:3px solid #d4d4d8;white-space:pre-wrap">${esc(i.body)}</blockquote>
<p>${esc(how)} <a href="${esc(i.threadUrl)}">Open the conversation</a></p>
<p style="color:#52525b;font-size:13px">${esc(safety)}</p>
<p style="color:#71717a;font-size:12px"><a href="${esc(i.settingsUrl)}" style="color:#71717a">Change message emails</a> · <a href="${esc(i.unsubscribeUrl)}" style="color:#71717a">Turn them off</a></p>
</body></html>`;
  return {
    to: i.recipient.email,
    from,
    replyTo: i.replyByEmail ? replyAddress(i.conversationId, i.recipient.id, from) : from,
    subject,
    text,
    html,
    headers: { "List-Unsubscribe": `<${i.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

export type RelayResult = { status: "sent" | "off" | "preview" | "suppressed" | "failed"; id?: string; error?: string };

/** Send it, unless the recipient turned message emails off. Never throws. */
export async function relayEmail(i: RelayInput, provider: MailProvider = getMailProvider()): Promise<RelayResult> {
  if (!i.recipient.emailMessages) return { status: "off" };
  try {
    const mail = buildRelayEmail(i);
    assertSender(mail.from);
    const { id } = await provider.send(mail);
    return { status: provider.name === "preview" ? "preview" : "sent", id };
  } catch (e) {
    if (e instanceof SuppressedError) return { status: "suppressed" };
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
}
