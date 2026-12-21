/**
 * Sneakers: secondary market only, never new drops (config/sneakers.json).
 * Pure, so the importer and the sourcing screen decide the same way.
 */
import rulesJson from "../../config/sneakers.json" with { type: "json" };
import { hasKeyword, words } from "./posters.ts";

export type SneakerRules = {
  sneaker: string[];
  notSneaker: string[];
  refuse: string[];
  dated: string[];
  deadstock: string[];
  brandNew: string[];
  resaleHosts: string[];
  minAgeYears: number;
};
export const SNEAKER_RULES = rulesJson as SneakerRules;

export type SneakerVerdict = { ok: true; why: string } | { ok: false; why: string };

const any = (text: string, list: string[]) => list.find((k) => hasKeyword(text, k));

/** A pair of sneakers, not an ad, poster or toy of one. */
export function isSneaker(title: string, rules: SneakerRules = SNEAKER_RULES): boolean {
  const t = words(title);
  return !!any(t, rules.sneaker) && !any(t, rules.notSneaker);
}

function host(url: string | null | undefined): string {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : "";
  } catch {
    return "";
  }
}

/** The earliest plausible release year in the title (1970 to now). */
function titleYear(title: string, nowYear: number): number | null {
  const ys = [...title.matchAll(/(?<!\d)(19[7-9]\d|20[0-4]\d)(?!\d)/g)].map((m) => Number(m[1])).filter((y) => y <= nowYear);
  return ys.length ? Math.min(...ys) : null;
}

/**
 * Whether a sneaker listing is secondary market. Worn pairs and resale shops
 * pass; a pair dated minAgeYears back, OG or vintage passes; deadstock with no
 * date passes to the queue, where a person decides; current releases, brand
 * new with no date, and replicas are refused.
 */
export function sneakerVerdict(
  item: { title: string; sellerText?: string | null; url?: string | null; condition?: string | null },
  nowYear: number,
  rules: SneakerRules = SNEAKER_RULES,
): SneakerVerdict {
  const t = words(item.title);
  const bad = any(t, rules.refuse);
  if (bad) return { ok: false, why: `"${bad}"` };
  const y = titleYear(item.title, nowYear);
  const used = !!item.condition && /^(USED_|FOR_PARTS)/.test(item.condition);
  if (y !== null && y > nowYear - rules.minAgeYears && !used) return { ok: false, why: `a ${y} release` };
  if (used) return { ok: true, why: "worn" };
  if (rules.resaleHosts.includes(host(item.url))) return { ok: true, why: "resale shop" };
  if (y !== null) return { ok: true, why: `dated ${y}` };
  const dated = any(t, rules.dated);
  if (dated) return { ok: true, why: `"${dated}"` };
  const ds = any(t, rules.deadstock);
  if (ds) return { ok: true, why: `"${ds}", no date: check it` };
  const nw = any(words(`${item.title} ${item.sellerText ?? ""}`), rules.brandNew);
  if (nw || item.condition === "NEW_OPEN_BOX") return { ok: false, why: "new with no date" };
  return { ok: true, why: "no sign either way: check it" };
}
