/**
 * The shared moderation rules (config/moderation-rules.json), for every importer.
 * Pure, so `npm run test:sourcing` covers it. Rules with a `check` need the
 * database or the network and are run by scripts/import-finds.ts itself.
 */
import config from "../../../config/moderation-rules.json" with { type: "json" };

export type ModerationAction = "block" | "review";
export type ModerationItem = {
  title: string;
  note?: string | null; // the finder's note
  rawCategory?: string | null; // the category the finder gave, as text
  category?: string | null; // the category key it will be queued under
  url?: string | null;
  shop?: string | null; // sourceName
  sellerText?: string | null;
  imageUrl?: string | null;
};
export type ModerationVerdict = {
  action: ModerationAction;
  ruleId: string;
  name: string;
  /** "R5: firearm or cap/toy gun (\"pistol\")", for logs and the queue badge. */
  reason: string;
};

type Field = "title" | "listing" | "sellerText" | "imageUrl";
export type RawRule = {
  id: string;
  name: string;
  action: ModerationAction;
  added: string;
  why: string;
  on?: Field;
  match?: string;
  also?: string;
  unless?: string;
  flags?: string;
  shops?: string[];
  shopNames?: string[];
  categories?: string;
  minYear?: number;
  noYearBefore?: number;
  check?: "sharedImage" | "imageUnreadable";
  minShared?: number;
};

const re = (p: string | undefined, f: string | undefined) => (p ? new RegExp(p, f ?? "i") : null);
export const RULES: RawRule[] = config.rules as RawRule[];
const COMPILED = RULES.filter((r) => !r.check).map((r) => ({
  ...r,
  matchRe: re(r.match, r.flags),
  alsoRe: re(r.also, r.flags),
  unlessRe: re(r.unless, r.flags),
  catRe: re(r.categories, ""),
  shopNamesLc: (r.shopNames ?? []).map((s) => s.toLowerCase()),
}));

/** A rule that the importer runs itself (sharedImage, imageUnreadable). */
export function checkRule(check: NonNullable<RawRule["check"]>): RawRule | null {
  return RULES.find((r) => r.check === check) ?? null;
}

export function verdictFor(rule: RawRule, detail?: string): ModerationVerdict {
  return { action: rule.action, ruleId: rule.id, name: rule.name, reason: `${rule.id}: ${rule.name}${detail ? ` ("${detail}")` : ""}` };
}

export function hostOf(url?: string | null): string | null {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : null;
  } catch {
    return null;
  }
}

const yearsIn = (t: string) => [...t.matchAll(/(?<!\d)(1[6-9]\d\d|20[0-2]\d)(?!\d)/g)].map((m) => Number(m[1]));

function textFor(item: ModerationItem, on: Field | undefined): string | null {
  switch (on ?? "title") {
    case "title":
      return item.title;
    case "listing":
      return [item.title, item.note, item.rawCategory].filter(Boolean).join(" ");
    case "sellerText":
      return item.sellerText || null;
    case "imageUrl":
      return item.imageUrl || null;
  }
}

/**
 * The first rule a listing breaks: a block rule if any, else the first review
 * rule, else null. Only the fields given are judged, so a call with just the
 * title skips shop, category, seller-text and photo rules.
 */
export function moderate(item: ModerationItem): ModerationVerdict | null {
  const host = hostOf(item.url);
  const shop = item.shop?.toLowerCase() ?? null;
  const years = yearsIn(item.title);
  let review: ModerationVerdict | null = null;
  for (const r of COMPILED) {
    if (r.shops?.length || r.shopNamesLc.length) {
      const byHost = !!host && !!r.shops?.some((h) => host === h || host.endsWith(`.${h}`));
      const byName = !!shop && r.shopNamesLc.includes(shop);
      if (!byHost && !byName) continue;
    }
    if (r.catRe && !(item.category && r.catRe.test(item.category))) continue;
    const text = textFor(item, r.on);
    if (r.matchRe || r.alsoRe || r.unlessRe) {
      if (text === null) continue;
      if (r.matchRe && !r.matchRe.test(text)) continue;
      if (r.alsoRe && !r.alsoRe.test(text)) continue;
      if (r.unlessRe && r.unlessRe.test(text)) continue;
    }
    if (r.minYear !== undefined && !years.some((y) => y >= r.minYear!)) continue;
    if (r.noYearBefore !== undefined && years.some((y) => y < r.noYearBefore!)) continue;
    const hit = r.matchRe && text ? text.match(r.matchRe)?.[0] : undefined;
    const v = verdictFor(r, r.on === "imageUrl" ? undefined : hit);
    if (r.action === "block") return v;
    review ??= v;
  }
  return review;
}

/** The image path a placeholder check compares: no query string, any case. */
export function imageKey(url: string | null | undefined): string | null {
  return url ? url.split("?")[0].toLowerCase() : null;
}
