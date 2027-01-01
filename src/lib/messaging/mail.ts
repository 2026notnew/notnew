/**
 * Outgoing mail, behind one interface so callers never know the provider. The provider itself is
 * chosen in mail/provider.ts (MAIL_PROVIDER=ses sends; anything else writes files for reading).
 *
 * Sender identity: always a NotNew address (mail/addresses.ts), never the althewops / Al Adami one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mailAddresses } from "@/lib/mail/addresses";

export type OutboundMail = {
  to: string;
  from: string; // a NotNew address; the display name is added by the provider
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
};

export interface MailProvider {
  readonly name: string;
  send(mail: OutboundMail): Promise<{ id: string }>;
}

/** The address messages go out from: MESSAGES_FROM if set, else hello@ on the site's domain. */
export function messageSender(): string {
  return assertSender(process.env.MESSAGES_FROM || mailAddresses().hello);
}

/** Refuse any address that is the personal or restaurant identity. */
export function assertSender(address: string): string {
  const a = address.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw new Error(`Not an email address: ${address}`);
  if (/althewops|adami/.test(a)) throw new Error("NotNew mail must not be sent from the althewops identity");
  return a;
}

/** Writes each mail to a folder instead of sending it. */
export class PreviewMailProvider implements MailProvider {
  readonly name = "preview";
  private dir: string;
  constructor(dir = join(process.env.HOME ?? ".", "notnew-server", "logs", "messages")) {
    this.dir = dir;
  }
  async send(mail: OutboundMail): Promise<{ id: string }> {
    mkdirSync(this.dir, { recursive: true });
    const id = `${Date.now()}-${mail.to.replace(/[^a-z0-9@.]+/gi, "_")}`;
    writeFileSync(join(this.dir, `${id}.html`), mail.html);
    writeFileSync(
      join(this.dir, `${id}.txt`),
      `From: ${mail.from}\nTo: ${mail.to}\nReply-To: ${mail.replyTo ?? ""}\nSubject: ${mail.subject}\n\n${mail.text}`,
    );
    return { id };
  }
}
