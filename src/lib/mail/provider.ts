/**
 * Which mail provider the app uses. Off by default: MAIL_PROVIDER=ses is the only switch that
 * sends real mail; anything else writes mail to files for reading (preview). The real provider is
 * wrapped so suppressed addresses are refused before SES is ever called.
 */
import { PreviewMailProvider, type MailProvider } from "@/lib/messaging/mail";
import { SuppressingProvider, isSuppressed } from "./suppression";
import { SesMailProvider } from "./ses";

export const mailMode = (): "ses" | "preview" => (process.env.MAIL_PROVIDER === "ses" ? "ses" : "preview");

let override: MailProvider | null = null;
let live: MailProvider | null = null;

/** For tests and one-off scripts. */
export function setMailProvider(p: MailProvider | null): void {
  override = p;
}

export function getMailProvider(): MailProvider {
  if (override) return override;
  if (mailMode() === "ses") {
    live ??= new SuppressingProvider(new SesMailProvider(), async (email) => {
      const { prisma } = await import("@/lib/prisma");
      return isSuppressed(prisma, email);
    });
    return live;
  }
  return new PreviewMailProvider();
}

export const hasRealMailProvider = (): boolean => getMailProvider().name !== "preview";
