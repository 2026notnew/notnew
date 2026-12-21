/**
 * The shared moderation rules (config/moderation-rules.json), for every importer.
 * Pure, so `npm run test:sourcing` can cover it.
 */
import config from "../../../config/moderation-rules.json" with { type: "json" };

export type ModerationAction = "block" | "review";
export type ModerationItem = {
  title: string;
  url?: string | null;
  shop?: string | null; // sourceName
  category?: string | null;
};
export type ModerationVerdict = { action: ModerationAction; ruleId: string; reason: string } | null;

type RawRule = {
  id: string; name: string; action: ModerationAction; match?: string; also?: string; unless?: string;
  shops?: string[]; shopNames?: string[]; categories?: string; minYear?: number; noYearBefore?: number; flags?: string;
};
const re = (p: string | undefined, f = "i") => (p ? new RegExp(p, f) : null);
const RULES = (config.rules as RawRule[]).map((r) => ({
  ...r,
  matchRe: re(r.match, r.flags ?? "i"),
  alsoRe: re(r.also, r.flags ?? "i"),
  unlessRe: re(r.unless, r.flags ?? "i"),
  catRe: re(r.categories, ""),
  shopNamesLc: (r.shopNames ?? []).map((s) => s.toLowerCase()),
}));

const hostOf = (url?: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : null;
  } catch {
    return null;
  }
};
const yearsIn = (t: string) => [...t.matchAll(/(?<!\d)(1[6-9]\d\d|20[0-2]\d)(?!\d)/g)].map((m) => Number(m[1]));

/** The first rule a listing breaks, block rules before review rules. */
export function moderate(item: ModerationItem): ModerationVerdict {
  const host = hostOf(item.url);
  const shop = item.shop?.toLowerCase() ?? null;
  const years = yearsIn(item.title);
  let review: ModerationVerdict = null;
  for (const r of RULES) {
    if ((r.shops?.length || r.shopNamesLc.length) &&
        !(host && r.shops?.some((h) => host === h || host.endsWith(`.${h}`))) &&
        !(shop && r.shopNamesLc.includes(shop))) continue;
    if (r.catRe && !(item.category && r.catRe.test(item.category))) continue;
    if (r.matchRe && !r.matchRe.test(item.title)) continue;
    if (r.alsoRe && !r.alsoRe.test(item.title)) continue;
    if (r.unlessRe && r.unlessRe.test(item.title)) continue;
    if (r.minYear !== undefined && !years.some((y) => y >= r.minYear!)) continue;
    if (r.noYearBefore !== undefined && years.some((y) => y < r.noYearBefore!)) continue;
    const v = { action: r.action, ruleId: r.id, reason: `${r.id}: ${r.name}` };
    if (r.action === "block") return v;
    review ??= v;
  }
  return review;
}
