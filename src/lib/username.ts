import { SITE_NAME } from "@/lib/site";

/**
 * Usernames people pick on the Account page. They show on comments and work as a
 * sign-in name in Clerk, so they follow Clerk's default rules (4 to 64 characters,
 * no specials) and are kept to 30 so they fit beside a comment.
 */
export const USERNAME_MIN = 4;
export const USERNAME_MAX = 30;
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const RESERVED = ["admin", "administrator", "moderator", "mod", "staff", "support", "help", "system", "notnew", "onlyold", "root", "null", "undefined"];

export type UsernameProblem = "short" | "long" | "chars" | "reserved";

export function checkUsername(raw: string): { name: string; problem?: UsernameProblem } {
  const name = raw.trim().replace(/^@/, "");
  if (name.length < USERNAME_MIN) return { name, problem: "short" };
  if (name.length > USERNAME_MAX) return { name, problem: "long" };
  if (!USERNAME_PATTERN.test(name)) return { name, problem: "chars" };
  const lower = name.toLowerCase();
  const site = SITE_NAME.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (RESERVED.includes(lower) || lower === site || lower.includes("staff")) return { name, problem: "reserved" };
  return { name };
}

export const USERNAME_MESSAGES: Record<string, string> = {
  short: `Usernames need at least ${USERNAME_MIN} characters.`,
  long: `Usernames can be at most ${USERNAME_MAX} characters.`,
  chars: "Use letters, numbers, - and _ only, starting with a letter or number.",
  reserved: "That name is reserved. Pick another.",
  taken: "Someone already has that username.",
  clerk: "The sign-in service turned that username down. Try another, or try again in a moment.",
};
