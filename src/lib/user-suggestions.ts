/**
 * User category suggestions: validation, grouping and rate limit. Pure; the
 * actions are in src/lib/category-actions.ts.
 */
import SUGGEST_CFG from "../../config/category-suggestions.json" with { type: "json" };

export const USER_SUGGEST = {
  perDay: (SUGGEST_CFG as { userPerDay?: number }).userPerDay ?? 10,
  nameMax: (SUGGEST_CFG as { userNameMax?: number }).userNameMax ?? 40,
};

type Cat = { key: string; slug: string; label: string };

/** A proposed name, tidied: letters, digits, spaces, & and -; null if too short. */
export function cleanName(raw: string, max = USER_SUGGEST.nameMax): string | null {
  const s = raw
    .replace(/[^\p{L}\p{N}&\- ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return s.length >= 3 ? s : null;
}

/** An existing category a typed name means (label or slug, any case, & = and). */
export function existingFor(name: string, cats: Cat[]): string | null {
  const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  const n = norm(name);
  return cats.find((c) => norm(c.label) === n || norm(c.slug) === n)?.key ?? null;
}

export function groupKeyOf(s: { targetKey: string | null; name: string | null }): string {
  return s.targetKey ? `cat:${s.targetKey}` : `new:${(s.name ?? "").toLowerCase()}`;
}

export type SuggestionInput =
  | { ok: true; targetKey: string | null; name: string | null; parentKey: string | null; groupKey: string }
  | { ok: false; error: string };

/**
 * What a user's form means: an existing category, or a new name (which turns
 * into an existing category when it matches one).
 */
export function readSuggestion(
  form: { to: string; name: string; parent: string },
  cats: Cat[],
  currentKey: string,
): SuggestionInput {
  let targetKey: string | null = null;
  let name: string | null = null;
  let parentKey: string | null = null;
  if (form.name.trim()) {
    name = cleanName(form.name);
    if (!name) return { ok: false, error: "A category name needs at least 3 letters." };
    targetKey = existingFor(name, cats);
    if (targetKey) name = null;
    else if (form.parent) {
      if (!cats.some((c) => c.key === form.parent)) return { ok: false, error: "Pick a parent from the list." };
      parentKey = form.parent;
    }
  } else if (form.to) {
    if (!cats.some((c) => c.key === form.to)) return { ok: false, error: "Pick a category from the list." };
    targetKey = form.to;
  } else {
    return { ok: false, error: "Pick a category or type a new one." };
  }
  if (targetKey === currentKey) return { ok: false, error: "It's already in that category." };
  return { ok: true, targetKey, name, parentKey, groupKey: groupKeyOf({ targetKey, name }) };
}

export function underLimit(countLastDay: number, perDay = USER_SUGGEST.perDay): boolean {
  return countLastDay < perDay;
}

export type SuggestionRow = {
  id: string;
  groupKey: string;
  targetKey: string | null;
  name: string | null;
  parentKey: string | null;
  findId: string;
  findTitle: string;
  findCategory: string;
  username: string;
  createdAt: Date;
};

export type SuggestionGroup = {
  groupKey: string;
  targetKey: string | null;
  name: string | null;
  /** Most suggested parent for a new name (ties: first suggested). */
  parentKey: string | null;
  count: number;
  users: string[];
  finds: { id: string; title: string; category: string }[];
  ids: string[];
  latest: Date;
};

/** Open suggestions grouped by name, most suggested first. */
export function groupSuggestions(rows: SuggestionRow[]): SuggestionGroup[] {
  const map = new Map<string, SuggestionRow[]>();
  for (const r of rows) map.set(r.groupKey, [...(map.get(r.groupKey) ?? []), r]);
  const groups = [...map.entries()].map(([groupKey, rs]) => {
    const sorted = [...rs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const parents = new Map<string, number>();
    for (const r of sorted) if (r.parentKey) parents.set(r.parentKey, (parents.get(r.parentKey) ?? 0) + 1);
    const parentKey = [...parents.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const finds = new Map<string, { id: string; title: string; category: string }>();
    for (const r of sorted) finds.set(r.findId, { id: r.findId, title: r.findTitle, category: r.findCategory });
    return {
      groupKey,
      targetKey: sorted[0].targetKey,
      name: sorted[0].name,
      parentKey,
      count: sorted.length,
      users: [...new Set(sorted.map((r) => r.username))],
      finds: [...finds.values()],
      ids: sorted.map((r) => r.id),
      latest: sorted[sorted.length - 1].createdAt,
    };
  });
  return groups.sort((a, b) => b.count - a.count || b.latest.getTime() - a.latest.getTime());
}
