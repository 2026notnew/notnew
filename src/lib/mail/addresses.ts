/**
 * Every address NotNew mail uses, in one place. Defaults are on the site's own domain;
 * each can be overridden from the environment (a staging site, a test mailbox).
 * The sending identity is never the althewops / Al Adami one (see assertSender in messaging/mail.ts).
 */
import { SITE_DOMAIN } from "@/lib/site";

const env = (k: string) => process.env[k]?.trim() || undefined;

export function mailAddresses() {
  return {
    /** Member-facing mail: message relays and the new-finds email. */
    hello: env("MAIL_FROM_HELLO") ?? `hello@${SITE_DOMAIN}`,
    /** Automatic notices nobody should answer. */
    noreply: env("MAIL_FROM_NOREPLY") ?? `noreply@${SITE_DOMAIN}`,
    /** Where staff notices (photo check, data checks) go. */
    staff: env("STAFF_MAIL_TO") ?? `staff@${SITE_DOMAIN}`,
    support: `support@${SITE_DOMAIN}`,
    /** The mail-only subdomain SES receives replies on (reply.notnew.com); unset = reply-by-email off. */
    replyDomain: env("MESSAGE_REPLY_DOMAIN"),
  };
}

export const SUPPORT_EMAIL = `support@${SITE_DOMAIN}`;
