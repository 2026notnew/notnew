/**
 * Sends one digest through Amazon SES, or, with no ALERTS_FROM set (or a
 * preview directory asked for), writes it to disk instead so it can be read
 * before any mail goes out. ALERTS_FROM must be an SES-verified address.
 */
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderHtml, renderText, type Digest } from "./render";

let ses: SESv2Client | null = null;

export type SendResult = { via: "ses"; messageId: string } | { via: "preview"; path: string };

export async function sendDigest(to: string, d: Digest, opts: { previewDir?: string } = {}): Promise<SendResult> {
  const html = renderHtml(d);
  const text = renderText(d);
  const from = process.env.ALERTS_FROM;
  if (opts.previewDir || !from) {
    const dir = opts.previewDir ?? join(process.env.HOME ?? ".", "notnew-server", "logs", "digests");
    mkdirSync(dir, { recursive: true });
    const base = join(dir, `${new Date().toISOString().slice(0, 10)}-${to.replace(/[^a-z0-9@.]+/gi, "_")}`);
    writeFileSync(`${base}.html`, html);
    writeFileSync(`${base}.txt`, `To: ${to}\nSubject: ${d.subject}\n\n${text}`);
    return { via: "preview", path: `${base}.html` };
  }
  ses ??= new SESv2Client({ region: process.env.AWS_REGION });
  const r = await ses.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: d.subject, Charset: "UTF-8" },
          Body: { Html: { Data: html, Charset: "UTF-8" }, Text: { Data: text, Charset: "UTF-8" } },
          // One-click unsubscribe (RFC 8058): Gmail and Yahoo expect it from bulk senders.
          Headers: [
            { Name: "List-Unsubscribe", Value: `<${d.unsubscribeUrl}>` },
            { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
          ],
        },
      },
    }),
  );
  return { via: "ses", messageId: r.MessageId ?? "" };
}
