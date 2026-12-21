/**
 * Child-category suggestions inside an existing category: makers and other
 * names that lead many titles (Watches > Cartier, Guitars > Gibson). Pure;
 * suggest-run.ts stores what this finds. Config: category-suggestions.json
 * "children".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasKeyword, words } from "./posters.ts";
import { WATCH_BRANDS, brandOf } from "./watch-brands.ts";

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

const WATCHY = /\b(watch|watches|wristwatch|chronograph|advertisement|ad|ads|dial|ref\.?|reference)\b/i;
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

/** "ロント(RONT" -> "RONT", "STURMANSKIE(シュトゥルマンスキー" -> "STURMANSKIE": the Latin half of a half-translated name. */
export function latinPart(label: string): string {
  if (!/[\u3000-\u9fff\uff00-\uffef]/u.test(label)) return label;
  const latin = label.split(/[\s()（）\/・「」]+/).filter((p) => p && !/[\u3000-\u9fff\uff00-\uffef]/u.test(p) && /\p{L}/u.test(p));
  return latin.join(" ") || label;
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
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const best = top && latinPart(top);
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
    const inWatches = isWatchTree(cat.key, cats);
    const made = new Map<string, ChildSuggestion>();
    for (const [name] of picked) {
      // Count every title that names it anywhere, not only as its lead.
      let hits = own.filter((it) => hasKeyword(words(it.title), name));
      if (hits.length < cfg.minItems) continue;
      // A watch maker gets its one official name, whatever the titles do ("Lange &" and
      // "Jaeger LeCoultre" / "Jaeger-LeCoultre" are A. Lange & Söhne and Jaeger-LeCoultre).
      // (Inside a maker's own category its name is the parent, not a child: Rolex > Datejust.)
      const brands = hits.map((h) => brandOf(h.title, inWatches)).map((b) => (b && b.theme !== cat.theme ? b : null));
      const brand = brands.find((b) => b && brands.filter((x) => x === b).length >= hits.length * 0.6) ?? null;
      if (brand) {
        // Already filed under this category, or watches and watch ads sitting outside Watches (Rolex ads in
        // Automobilia): a maker child there would be a second Rolex. Cartier jewelry under Jewelry is fine.
        if (cats.some((c) => c.parentKey === cat.key && c.theme === brand.theme)) continue;
        if (!inWatches && hits.filter((h) => WATCHY.test(h.title)).length >= hits.length * 0.5) continue;
        hits = own.filter((it) => brandOf(it.title, inWatches) === brand);
        if (hits.length < cfg.minItems) continue;
        const prev = made.get(brand.theme);
        if (prev && prev.count >= hits.length) continue;
        made.set(brand.theme, { parentKey: cat.key, name: brand.theme, label: brand.label, count: hits.length, examples: hits.map((h) => h.title).slice(0, cfg.examples) });
        continue;
      }
      const titles = hits.map((h) => h.title);
      out.push({ parentKey: cat.key, name, label: labelFor(name, titles), count: hits.length, examples: titles.slice(0, cfg.examples) });
    }
    // Watch makers counted straight from the brand list too, so spellings split across
    // "Jaeger-LeCoultre" and "Jaeger LeCoultre" add up (a maker category's own children are models).
    if (inWatches && !cat.theme) {
      for (const b of WATCH_BRANDS) {
        if (made.has(b.theme) || cats.some((c) => c.parentKey === cat.key && c.theme === b.theme)) continue;
        const hits = own.filter((it) => brandOf(it.title, true) === b);
        if (hits.length >= cfg.minItems) made.set(b.theme, { parentKey: cat.key, name: b.theme, label: b.label, count: hits.length, examples: hits.map((h) => h.title).slice(0, cfg.examples) });
      }
    }
    out.push(...made.values());
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Watches & Clocks and everything under it. */
function isWatchTree(key: string, cats: Cat[]): boolean {
  for (let k: string | null | undefined = key; k; k = cats.find((c) => c.key === k)?.parentKey) if (k.startsWith("WATCHES")) return true;
  return false;
}
