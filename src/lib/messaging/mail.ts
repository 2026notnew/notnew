/**
 * Outgoing mail for member-listing messages, behind one interface so the provider
 * (Gmail SMTP or SES) can be chosen later without touching callers. No provider is wired:
 * until one is set, mail is written to files for reading, as the new-finds digest does.
 *
 * Sender identity: always the NotNew mailbox, never the althewops / Al Adami one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const NOTNEW_MAIL_IDENTITY = "2026notnew@gmail.com";

export type OutboundMail = {
  to: string;
  from: string; // the NotNew identity; the display name is added by the provider
  replyTo: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
};

export interface MailProvider {
  readonly name: string;
  send(mail: OutboundMail): Promise<{ id: string }>;
}

/** The address messages go out from: MESSAGES_FROM if set, else the NotNew mailbox. */
export function messageSender(): string {
  return assertSender(process.env.MESSAGES_FROM || NOTNEW_MAIL_IDENTITY);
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
      `From: ${mail.from}\nTo: ${mail.to}\nReply-To: ${mail.replyTo}\nSubject: ${mail.subject}\n\n${mail.text}`,
    );
    return { id };
  }
}

let configured: MailProvider | null = null;

/** The one place a real provider gets wired in (later). */
export function setMailProvider(p: MailProvider | null): void {
  configured = p;
}

export const getMailProvider = (): MailProvider => configured ?? new PreviewMailProvider();
export const hasRealMailProvider = (): boolean => configured !== null;
