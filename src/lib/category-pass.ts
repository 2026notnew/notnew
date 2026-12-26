/**
 * Files a new find into the subcategories made by the category pass
 * (docs/category-pass/tree.txt), using the same title-word rules the one-off
 * move used, so new finds land where the old ones were put. Pure, no AI.
 * Leaves the category alone when no rule matches, when two rules point at
 * different categories (ambiguous), or when the target does not exist.
 */
import { RULES, type Rule } from "./category-pass-rules";

const compile = (src: string) => new RegExp(`(?<![a-z0-9])(?:${src})(?![a-z0-9])`, "i");
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Compiled = { r: Rule; any: RegExp[]; none: RegExp[] };
const COMPILED: Compiled[] = RULES.map((r) => ({ r, any: r.any.map(compile), none: (r.none ?? []).map(compile) }));

export type PassVerdict = { category: string; rule: string | null };

export function categoryPassRoute(category: string, title: string, valid?: Set<string>, compiled: Compiled[] = COMPILED): PassVerdict {
  const none = { category, rule: null };
  const t = norm(title);
  const hits = compiled.filter((c) => c.r.from.includes(category) && c.any.some((re) => re.test(t)) && !c.none.some((re) => re.test(t)));
  if (!hits.length) return none;
  const top = Math.max(...hits.map((h) => h.r.weight ?? 0));
  const best = hits.filter((h) => (h.r.weight ?? 0) === top);
  if (new Set(best.map((h) => h.r.to)).size > 1) return none;
  const hit = best[0];
  if (hit.r.to === category || (valid && !valid.has(hit.r.to))) return none;
  return { category: hit.r.to, rule: hit.r.id };
}
