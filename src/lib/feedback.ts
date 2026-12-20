export const FEEDBACK_MIN = 5;
export const FEEDBACK_MAX = 2000;
// Past this many unreviewed rows the form stops accepting, so a spam run can't bury the queue.
export const FEEDBACK_PENDING_CAP = 200;

export type CleanFeedback = { body: string; page: string | null } | { error: string };

/** Validates popup input. `website` is a honeypot people never see; bots fill it. */
export function cleanFeedback(input: { body: unknown; page: unknown; website?: unknown }): CleanFeedback | null {
  if (String(input.website ?? "").trim()) return null;
  const body = String(input.body ?? "").replace(/\r\n/g, "\n").trim();
  if (body.length < FEEDBACK_MIN) return { error: "Tell us a little more." };
  if (body.length > FEEDBACK_MAX) return { error: `Keep it under ${FEEDBACK_MAX} characters.` };
  const raw = String(input.page ?? "").trim();
  // Only site paths are kept; anything else would be visitor-controlled text posing as a URL.
  const page = /^\/[^\s]{0,300}$/.test(raw) ? raw : null;
  return { body, page };
}
