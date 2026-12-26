/**
 * Poster sorting: is an item a poster, and which child categories (Rock,
 * Advertising, both, or neither) does it belong to. Plain keyword and shop
 * rules from config/import-finds.json ("posters"); no AI. Pure, so the
 * importer, the sourcing run and the backfill all decide the same way.
 */

import rulesJson from "../../config/posters.json" with { type: "json" };

export type PosterRules = {
  /** Words that make an item a poster. */
  match: string[];
  /** Look-alikes that aren't posters (four-poster bed, postcard). These win. */
  notPoster: string[];
  /** Hosts that sell posters, so a title without the word still counts (flagged for review). */
  shops: string[];
  /** Child slug -> words; `weak` words still count but flag the item for review. category: the child's Category key. */
  children: Record<string, { keywords: string[]; weak?: string[]; category?: string }>;
  /** Themes from the importer that imply a child. */
  themes?: Record<string, string>;
};

/** Lower-case words padded with spaces, so " word " finds whole words. */
export function words(s: string): string {
  return ` ${s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // Letters NFKD leaves whole: Børge, Kjærholm, Straße, Łódź.
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ß/g, "ss")
    .replace(/ł/g, "l")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9&:+-]+/g, " ")
    .trim()} `;
}

export function hasKeyword(text: string, kw: string): boolean {
  // A trailing * matches a word that starts so ("bg-*" is BG-105 and BG-7): catalog numbers can't be listed.
  if (kw.endsWith("*")) return text.includes(words(kw.slice(0, -1)).trimEnd());
  return text.includes(words(kw));
}

export type PosterVerdict = {
  poster: boolean;
  subcategories: string[]; // child slugs, in config order
  unsure: string[]; // why a person should look at it
  byWord: boolean; // a poster word matched, not just the shop or theme
};

export function classifyPoster(
  rules: PosterRules,
  item: { title: string; note?: string | null; url?: string | null; theme?: string | null },
): PosterVerdict {
  const raw = words(`${item.title} ${item.note ?? ""}`);
  // Strip look-alikes first so "four poster bed" can't match "poster".
  const blocked = rules.notPoster.find((k) => hasKeyword(raw, k));
  let text = raw;
  for (const k of rules.notPoster) text = text.split(words(k)).join(" ");
  let host = "";
  try {
    host = item.url ? new URL(item.url).hostname.replace(/^www\./, "").toLowerCase() : "";
  } catch {}
  const unsure: string[] = [];

  const word = rules.match.find((k) => hasKeyword(text, k));
  const shop = rules.shops.find((s) => host === s || host.endsWith(`.${s}`));
  const themeChild = item.theme ? rules.themes?.[item.theme.toLowerCase()] : undefined;

  if (blocked && !word) return { poster: false, subcategories: [], unsure: [], byWord: false };
  if (blocked) unsure.push(`has "${blocked}" as well as "${word}"`);
  const poster = !!word || !!shop || !!themeChild;
  if (!poster) return { poster: false, subcategories: [], unsure: [], byWord: false };
  if (!word && shop) unsure.push(`poster only because the shop is ${shop}`);
  if (!word && !shop && themeChild) unsure.push(`poster only from theme "${item.theme}"`);

  const subcategories: string[] = [];
  for (const [slug, rule] of Object.entries(rules.children)) {
    const strong = rule.keywords.find((k) => hasKeyword(text, k));
    const weak = strong ? undefined : rule.weak?.find((k) => hasKeyword(text, k));
    if (strong || weak || themeChild === slug) subcategories.push(slug);
    if (weak) unsure.push(`${slug} only from the word "${weak}"`);
  }
  return { poster, subcategories, unsure, byWord: !!word };
}

export const POSTER_RULES = rulesJson as PosterRules;


/** Children for an item whose category is already decided (people pick it on the site). */
export function posterSubcategories(
  category: string,
  item: { title: string; note?: string | null; url?: string | null; theme?: string | null },
): string[] {
  return category === "POSTERS" ? classifyPoster(POSTER_RULES, item).subcategories : [];
}

/**
 * Category for an item, given the category the other rules chose. A poster
 * goes to the first child category its words name (Posters > Music & Concert),
 * else Posters itself; children are real categories now, so no subcategories.
 */
export function withPosterRules<C extends string>(
  category: C,
  item: { title: string; note?: string | null; url?: string | null; theme?: string | null },
  chosen = false,
  rules: PosterRules = POSTER_RULES,
): { category: C | string; subcategories: string[] } {
  // Already placed inside Posters (keys under it start POSTERS_): keep it.
  if (category.startsWith("POSTERS_")) return { category, subcategories: [] };
  const v = classifyPoster(rules, item);
  // A category the finder chose outright beats a poster-shop or theme guess;
  // poster shops also sell enamel signs and oil cans.
  if (chosen && category !== "POSTERS" && !v.byWord) return { category, subcategories: [] };
  if (!v.poster && category !== "POSTERS") return { category, subcategories: [] };
  const child = v.subcategories.map((s) => rules.children[s]?.category).find(Boolean);
  return { category: child ?? "POSTERS", subcategories: [] };
}
