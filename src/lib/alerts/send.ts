/**
 * Sends one digest through Gmail SMTP, or, with no ALERTS_FROM set (or a
 * preview directory asked for), writes it to disk instead so it can be read
 * before any mail goes out. ALERTS_FROM is the Gmail address (2026notnew@gmail.com) and GMAIL_APP_PASSWORD its app password.
 */
import nodemailer from "nodemailer";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderHtml, renderText, type Digest } from "./render";

let smtp: nodemailer.Transporter | null = null;

export type SendResult = { via: "smtp"; messageId: string } | { via: "preview"; path: string };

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
  smtp ??= nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: from, pass: process.env.GMAIL_APP_PASSWORD },
  });
  const r = await smtp.sendMail({
    from: `NotNew <${from}>`,
    to,
    subject: d.subject,
    html,
    text,
    // One-click unsubscribe (RFC 8058): Gmail and Yahoo expect it from bulk senders.
    headers: {
      "List-Unsubscribe": `<${d.unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
  return { via: "smtp", messageId: r.messageId };
}
