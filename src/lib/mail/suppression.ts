/**
 * Addresses we must not mail again: a permanent bounce, or a complaint ("this is spam").
 * SES itself keeps an account-level list too, but ours is what the app checks before any send,
 * so one bad address never costs reputation twice. Everything takes the database as a parameter.
 */
import type { PrismaClient } from "@prisma/client";
import type { MailProvider, OutboundMail } from "@/lib/messaging/mail";

export type SuppressionReason = "BOUNCE" | "COMPLAINT" | "MANUAL";

export class SuppressedError extends Error {
  readonly address: string;
  constructor(address: string) {
    super(`suppressed: ${address}`);
    this.address = address;
  }
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

type Db = Pick<PrismaClient, "mailSuppression">;

export async function isSuppressed(db: Db, email: string): Promise<boolean> {
  return (await db.mailSuppression.count({ where: { email: normalizeEmail(email) } })) > 0;
}

/** Idempotent: a repeat report of the same address keeps the first row, but a complaint outranks a bounce. */
export async function suppress(db: Db, email: string, reason: SuppressionReason, detail?: string): Promise<void> {
  const e = normalizeEmail(email);
  const detailText = detail?.slice(0, 500) ?? null;
  await db.mailSuppression.upsert({
    where: { email: e },
    create: { email: e, reason, detail: detailText },
    update: reason === "COMPLAINT" ? { reason, detail: detailText } : {},
  });
}

/** Refuses to hand mail to the inner provider for a suppressed recipient. */
export class SuppressingProvider implements MailProvider {
  readonly name: string;
  private inner: MailProvider;
  private check: (email: string) => Promise<boolean>;
  constructor(inner: MailProvider, check: (email: string) => Promise<boolean>) {
    this.inner = inner;
    this.check = check;
    this.name = inner.name;
  }
  async send(mail: OutboundMail): Promise<{ id: string }> {
    if (await this.check(mail.to)) throw new SuppressedError(mail.to);
    return this.inner.send(mail);
  }
}
