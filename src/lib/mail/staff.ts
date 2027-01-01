/**
 * Plain-text notices to staff (photo check, data checks). Goes out only when MAIL_PROVIDER=ses;
 * otherwise the caller writes its usual preview file, so nothing changes until mail is switched on.
 */
import { mailAddresses } from "./addresses";
import { getMailProvider, mailMode } from "./provider";

/** The default staff address, for the scripts that take an override from their own setting. */
export const staffMailTo = (override?: string) => override?.trim() || mailAddresses().staff;

/** "sent", or "preview" when the caller should write the notice to a file instead. */
export async function sendStaffMail(to: string, subject: string, text: string): Promise<"sent" | "preview"> {
  if (mailMode() !== "ses") return "preview";
  await getMailProvider().send({ to, from: mailAddresses().noreply, subject, text, html: "" });
  return "sent";
}
