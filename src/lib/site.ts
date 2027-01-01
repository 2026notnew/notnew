/**
 * The public name and domain, swappable before the notnew domain is secured.
 * NEXT_PUBLIC_ so client components get it; it is baked in at build time.
 */
export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || "NotNew";
export const SITE_DOMAIN = process.env.NEXT_PUBLIC_SITE_DOMAIN || "notnew.com";

// One mailbox for every public contact address and all outgoing mail.
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "2026notnew@gmail.com";

export const STAFF_DISPLAY_NAME = `${SITE_NAME} Staff`;
export const SYSTEM_CLERK_ID = "system_ingest";

// The system account's stored username was set when it was first created, so it would keep an old site name.
export function shownName(user: { username: string; clerkId: string }): string {
  return user.clerkId === SYSTEM_CLERK_ID ? STAFF_DISPLAY_NAME : user.username;
}
