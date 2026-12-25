/**
 * The find page's discussion: comments first, with a short "More like this"
 * strip after every 10 comments and a final row of 6 at the end. Pure, so
 * `npm run test:discussion` covers it. Nothing repeats: the closing row takes
 * the closest matches and the strips share the next ones in order.
 */
export const COMMENTS_PER_STRIP = 10;
export const STRIP_SIZE = 3;
export const FINAL_SIZE = 6;
/** A very long thread stops getting strips after this many, so the page stays light. */
export const MAX_STRIPS = 6;

export type Block<C, F> =
  | { kind: "comments"; items: C[] }
  | { kind: "strip"; items: F[] }
  | { kind: "final"; items: F[] };

/** How many strips a thread of n comments has: one after each full 10, none after the last. */
export const stripCount = (n: number): number => Math.min(MAX_STRIPS, Math.max(0, Math.ceil(n / COMMENTS_PER_STRIP) - 1));

/** How many similar finds to ask for so every strip and the closing row can be full. */
export const wantedFinds = (comments: number): number => FINAL_SIZE + STRIP_SIZE * stripCount(comments);

export function layoutDiscussion<C, F>(comments: C[], alike: F[]): Block<C, F>[] {
  const final = alike.slice(0, FINAL_SIZE);
  const rest = alike.slice(FINAL_SIZE);
  const blocks: Block<C, F>[] = [];
  const strips = stripCount(comments.length);
  let used = 0;
  for (let i = 0; i < comments.length; i += COMMENTS_PER_STRIP) {
    blocks.push({ kind: "comments", items: comments.slice(i, i + COMMENTS_PER_STRIP) });
    const index = i / COMMENTS_PER_STRIP;
    if (index < strips) {
      const items = rest.slice(used, used + STRIP_SIZE);
      // A strip with fewer than 3 would look broken: skip it rather than show a stub.
      if (items.length === STRIP_SIZE) {
        blocks.push({ kind: "strip", items });
        used += STRIP_SIZE;
      }
    }
  }
  if (final.length) blocks.push({ kind: "final", items: final });
  return blocks;
}
