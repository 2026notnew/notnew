/**
 * Checks on one message between members (config/message-rules.json). A hit is never a
 * refusal: the message is saved with the reason and held until staff clear it. Only an empty
 * or too-long message, or someone over the limits, is turned away.
 */
import rules from "../../../config/message-rules.json" with { type: "json" };

const PHRASES = new RegExp(`(?<![a-z0-9])(?:${rules.phrases.join("|")})(?![a-z0-9])`, "i");
const LINK = /https?:\/\/[^\s)>"']+|(?<![@\w])www\.[^\s)>"']+/gi;

export type MessageCheck = { ok: true; hold: string | null } | { ok: false; error: string };

export function checkMessage(raw: string): MessageCheck {
  const body = raw.trim();
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > rules.maxLength) return { ok: false, error: `Keep messages under ${rules.maxLength} characters.` };
  const reasons: string[] = [];
  const links = body.match(LINK)?.length ?? 0;
  if (links >= rules.links.holdAtOrAbove) reasons.push(`M1: contains ${links === 1 ? "a link" : `${links} links`}`);
  const phrase = body.match(PHRASES)?.[0];
  if (phrase) reasons.push(`M2: scam-style phrase "${phrase.toLowerCase()}"`);
  return { ok: true, hold: reasons.length ? reasons.join("; ").slice(0, 280) : null };
}

/** Over the limits? Counts are the sender's recent activity, read by the caller. */
export function messageRateLimited(newThreadsToday: number, messagesLastHour: number): string | null {
  if (newThreadsToday >= rules.rateLimit.newThreadsPerDay) return "You've contacted a lot of sellers today. Try again tomorrow.";
  if (messagesLastHour >= rules.rateLimit.messagesPerHour) return "You're sending messages quickly. Wait a little and try again.";
  return null;
}
