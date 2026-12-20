/**
 * The public name and domain, swappable before the notnew domain is secured.
 * NEXT_PUBLIC_ so client components get it; it is baked in at build time.
 */
export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || "NotNew";
export const SITE_DOMAIN = process.env.NEXT_PUBLIC_SITE_DOMAIN || "notnew.com";
