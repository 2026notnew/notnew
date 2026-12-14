/**
 * Child-category suggestions inside an existing category: makers and other
 * names that lead many titles (Watches > Cartier, Guitars > Gibson). Pure;
 * suggest-run.ts stores what this finds. Config: category-suggestions.json
 * "children".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasKeyword, words } from "./posters.ts";

export type ChildCfg = {
  minItems: number;
  minParent: number;
  examples: number;
  skipCategories: string[];
  stopwords: string[];
  givenNames: string[];
};

export const CHILDREN: ChildCfg = JSON.parse(
  readFileSync(join(process.cwd(), "config", "category-suggestions.json"), "utf8"),
).children;

export type ChildSuggestion = {
  parentKey: string;
  name: string; // lower-case phrase, matched in titles ("audemars piguet")
  label: string; // display casing ("Audemars Piguet")
  count: number;
  examples: string[];
};

type Cat = { key: string; parentKey: string | null; label: string; theme: string | null };
type Item = { category: string; title: string };

const YEARISH = /^(c|ca|circa)?\d{2,4}(s|'s|’s)?$|^\d{2,4}s?\/\d{2,4}s?$|^\d+(st|nd|rd|th)$/;

/** The name-like words a title leads with, and the words after " by ". */
function leads(title: string, stop: Set<string>): string[][] {
  const t = words(title).replace(/:/g, " ").trim().split(" ").filter(Boolean);
  const out: string[][] = [];
  let i = 0;
  while (i < t.length && (stop.has(t[i]) || YEARISH.test(t[i]) || t[i].length < 2)) i++;
  if (i < t.length) out.push(t.slice(i, i + 2));
  const by = t.indexOf("by");
  if (by >= 0 && by + 1 < t.length && !stop.has(t[by + 1])) out.push(t.slice(by + 1, by + 3));
  return out;
}

/** "bracket clock" -> "bracket clocks"; leaves plurals and mass nouns ending in s alone. */
export function pluralize(word: string): string {
  if (/s$/i.test(word)) return word;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(x|ch|sh|z)$/i.test(word)) return `${word}es`;
  return `${word}s`;
}

/** The title's own spelling of a name ("Børge Mogensen", "IWC"); falls back to title case. */
function labelFor(name: string, titles: string[]): string {
  const k = name.split(" ").length;
  const counts = new Map<string, number>();
  for (const t of titles) {
    const toks = t.split(/\s+/);
    for (let i = 0; i + k <= toks.length; i++) {
      const raw = toks.slice(i, i + k).join(" ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (words(raw).trim() === name) counts.set(raw, (counts.get(raw) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const title = (x: string) => x.replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());
  if (!best) return title(name);
  // A name written lower-case after its first word ("Bracket clock") is a kind of thing,
  // so the category takes the plural; capitalised names (Cartier, Hans Wegner) stay as written.
  const parts = best.split(" ");
  const last = parts[parts.length - 1];
  const common = last === last.toLowerCase() || [...counts.keys()].some((k) => { const w = k.split(" "); return w[w.length - 1] === w[w.length - 1].toLowerCase(); });
  if (common) return title([...parts.slice(0, -1), pluralize(last.toLowerCase())].join(" "));
  return best === best.toLowerCase() ? title(best) : best;
}

export function childSuggestions(items: Item[], cats: Cat[], themeKeywords: Map<string, string[]>, cfg: ChildCfg = CHILDREN): ChildSuggestion[] {
  const stop = new Set(cfg.stopwords);
  const given = new Set(cfg.givenNames);
  const byCat = new Map<string, Item[]>();
  for (const it of items) byCat.set(it.category, [...(byCat.get(it.category) ?? []), it]);
  const out: ChildSuggestion[] = [];

  for (const cat of cats) {
    // Pages go three levels deep, so a third-level category can't have children of its own.
    const parent = cat.parentKey ? cats.find((c) => c.key === cat.parentKey) : undefined;
    if (cfg.skipCategories.includes(cat.key) || parent?.parentKey) continue;
    const own = byCat.get(cat.key) ?? [];
    if (own.length < cfg.minParent) continue;
    // Names already covered: the category's own words and its children's themes and keywords.
    const covered = new Set(words(cat.label).trim().split(" "));
    for (const c of cats) {
      if (c.parentKey !== cat.key || !c.theme) continue;
      covered.add(c.theme);
      for (const k of themeKeywords.get(c.theme) ?? []) covered.add(k);
    }

    const uni = new Map<string, Set<number>>();
    const bi = new Map<string, Set<number>>();
    own.forEach((it, n) => {
      for (const l of leads(it.title, stop)) {
        const [a, b] = l;
        if (!covered.has(a) && !/^\d/.test(a) && a.length >= 3) uni.set(a, (uni.get(a) ?? new Set()).add(n));
        if (b && !stop.has(b) && !/^\d/.test(b)) {
          const ab = `${a} ${b}`;
          if (!covered.has(ab)) bi.set(ab, (bi.get(ab) ?? new Set()).add(n));
        }
      }
    });

    const picked = new Map<string, Set<number>>();
    for (const [a, n] of uni) {
      if (n.size < cfg.minItems || [...covered].some((c) => c.split(" ").includes(a))) continue;
      const pairs = [...bi.entries()].filter(([ab]) => ab.startsWith(`${a} `)).sort((x, y) => y[1].size - x[1].size);
      // "audemars piguet" over "audemars" when most of its uses carry both words.
      if (pairs[0] && pairs[0][1].size >= n.size * 0.6) picked.set(pairs[0][0], pairs[0][1]);
      // "hans" leading "Hans Wegner" and "Hans Olsen" is a first name, not a maker.
      else if (!given.has(a) && pairs.filter(([, m]) => m.size >= 2).length < 2) picked.set(a, n);
    }
    // Two-word names on their own (Hans Wegner, Kaare Klint).
    for (const [ab, m] of bi) if (m.size >= cfg.minItems && !picked.has(ab) && !picked.has(ab.split(" ")[0])) picked.set(ab, m);
    for (const [name] of picked) {
      // Count every title that names it anywhere, not only as its lead.
      const hits = own.filter((it) => hasKeyword(words(it.title), name));
      if (hits.length < cfg.minItems) continue;
      const titles = hits.map((h) => h.title);
      out.push({ parentKey: cat.key, name, label: labelFor(name, titles), count: hits.length, examples: titles.slice(0, cfg.examples) });
    }
  }
  return out.sort((a, b) => b.count - a.count);
}
