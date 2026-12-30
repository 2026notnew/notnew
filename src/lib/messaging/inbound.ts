/**
 * Replies that arrive by email. The mail source (an inbox poller) is not wired yet; this is
 * what any source has to produce, and the cleaning that turns a raw reply into the message
 * the other person should see.
 */
export type InboundMail = {
  messageId: string;
  from: string; // the sender's address, checked against the member the token names
  to: string[]; // every recipient address, so the reply address can be found
  text: string;
};

export interface InboundMailSource {
  /** Replies not yet handled. A real source marks them handled once returned. */
  poll(): Promise<InboundMail[]>;
}

/** The line our emails start with; everything under it in a reply is quoted. */
export const REPLY_MARKER = "— Reply above this line —";

const CUTS: RegExp[] = [
  new RegExp(REPLY_MARKER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  /^-{2,}\s*original message\s*-{2,}/im,
  /^on .{6,120}wrote:\s*$/im, // "On Tue, Dec 30, 2026 at 9:01 AM Chris <x@y> wrote:"
  /^on .{6,120}\n.{0,120}wrote:\s*$/im, // the same, wrapped onto two lines
  /^from:\s.+\n(?:sent|date):\s/im, // Outlook header block
  /^-- ?$/m, // signature delimiter
  /^sent from my (?:iphone|ipad|android|phone|galaxy)/im,
  /^get outlook for /im,
];

/** What the person actually typed: the reply above the quoted thread, signature and footer. */
export function stripQuotedReply(raw: string, max = 2000): string {
  let text = raw.replace(/\r\n?/g, "\n");
  let cut = text.length;
  for (const re of CUTS) {
    const m = re.exec(text);
    if (m && m.index < cut) cut = m.index;
  }
  text = text.slice(0, cut);
  // Drop any trailing run of quoted ("> ") lines left at the end.
  const lines = text.split("\n");
  while (lines.length && (/^\s*>/.test(lines[lines.length - 1]) || lines[lines.length - 1].trim() === "")) lines.pop();
  return lines.join("\n").trim().slice(0, max);
}
