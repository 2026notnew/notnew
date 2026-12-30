/**
 * A find's address: /finds/<top-level category>/<title words>-<id>.
 *
 * Only the trailing id decides which find loads. The category and title words
 * are for people and search engines; when they are stale (a retitle, a find
 * moved to another branch of the tree) the page 301s to the current address, so
 * the tree can be rearranged and titles edited without breaking a link.
 * The category is the top level, not the full path: deeper levels are what
 * the tree reshuffles most, and the full path rides along in the breadcrumb
 * markup instead.
 */

const MAX_WORDS_LEN = 60;
const ID_AT_END = /(?:^|-)(c[a-z0-9]{24})$/;

/** "Rolex Submariner ‘5513’ — Café Édition" -> "rolex-submariner-5513-cafe-edition". Empty when nothing usable is left. */
export function slugify(title: string): string {
  const words = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’‘`]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (words.length <= MAX_WORDS_LEN) return words;
  // Cut at a word boundary so a slug never ends mid-word.
  const cut = words.slice(0, MAX_WORDS_LEN + 1);
  const at = cut.lastIndexOf("-");
  return (at > 20 ? cut.slice(0, at) : words.slice(0, MAX_WORDS_LEN)).replace(/-+$/, "");
}

/** The last path segment: the title words, then the id. A title with no usable letters leaves just the id. */
export function findSlug(title: string, id: string): string {
  const words = slugify(title);
  return words ? `${words}-${id}` : id;
}

/** The id at the end of a find's last path segment, or null when there is none. */
export function idFromSlug(slug: string): string | null {
  return ID_AT_END.exec(slug)?.[1] ?? null;
}

/** The top-level ancestor's slug for a category key ("watches-clocks" for Watches > Rolex). */
export function topCategorySlug(
  all: { key: string; slug: string; parentKey: string | null }[],
  key: string,
): string {
  const byKey = new Map(all.map((c) => [c.key, c]));
  let c = byKey.get(key);
  for (let n = 0; c?.parentKey && n < 8; n++) c = byKey.get(c.parentKey) ?? c;
  return c?.slug ?? "finds";
}

export function findPath(top: string, find: { id: string; title: string }): string {
  return `/finds/${top}/${findSlug(find.title, find.id)}`;
}
