/**
 * Sends one digest through the mail provider (SES when MAIL_PROVIDER=ses), or, otherwise (or when a
 * preview directory is asked for), writes it to disk instead so it can be read before any mail goes out.
 * A suppressed address (bounced or complained) is never sent to.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderHtml, renderText, type Digest } from "./render";
import { assertSender } from "@/lib/messaging/mail";
import { mailAddresses } from "@/lib/mail/addresses";
import { getMailProvider, mailMode } from "@/lib/mail/provider";
import { SuppressedError } from "@/lib/mail/suppression";

export type SendResult = { via: "ses"; messageId: string } | { via: "preview"; path: string } | { via: "suppressed" };

export async function sendDigest(to: string, d: Digest, opts: { previewDir?: string } = {}): Promise<SendResult> {
  const html = renderHtml(d);
  const text = renderText(d);
  if (opts.previewDir || mailMode() !== "ses") {
    const dir = opts.previewDir ?? join(process.env.HOME ?? ".", "notnew-server", "logs", "digests");
    mkdirSync(dir, { recursive: true });
    const base = join(dir, `${new Date().toISOString().slice(0, 10)}-${to.replace(/[^a-z0-9@.]+/gi, "_")}`);
    writeFileSync(`${base}.html`, html);
    writeFileSync(`${base}.txt`, `To: ${to}\nSubject: ${d.subject}\n\n${text}`);
    return { via: "preview", path: `${base}.html` };
  }
  const from = assertSender(process.env.ALERTS_FROM || mailAddresses().hello);
  try {
    const r = await getMailProvider().send({
      to,
      from,
      replyTo: mailAddresses().support,
      subject: d.subject,
      text,
      html,
      // One-click unsubscribe (RFC 8058): Gmail and Yahoo expect it from bulk senders.
      headers: { "List-Unsubscribe": `<${d.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    return { via: "ses", messageId: r.id };
  } catch (e) {
    if (e instanceof SuppressedError) return { via: "suppressed" };
    throw e;
  }
}
