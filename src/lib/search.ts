/**
 * Search filters, parsed from the /search query string. Plain database
 * filters: words match the title or description, region is a set of
 * country codes, and the price bounds are in the viewer's currency.
 *
 * Distance: "near" is a town or post code the visitor types, geocoded
 * (src/lib/geocode.ts); finds are measured from their own map position,
 * which only finds whose seller's town is known have.
 */

import { parseChips } from "@/lib/chips";
import { CONDITION_LABELS, CONDITION_SLUGS, conditionScope, type ConditionKey } from "@/lib/condition";

export const REGIONS: Record<string, { label: string; countries: string[] }> = {
  "north-america": { label: "North America", countries: ["US", "CA", "MX"] },
  "uk-ireland": { label: "UK & Ireland", countries: ["GB", "IE"] },
  europe: {
    label: "Europe (incl. UK)",
    countries: [
      "GB", "IE", "FR", "DE", "NL", "BE", "LU", "CH", "AT", "IT", "ES", "PT", "DK", "SE", "NO", "FI", "IS",
      "PL", "CZ", "SK", "HU", "RO", "BG", "GR", "HR", "SI", "EE", "LV", "LT", "MT", "CY", "MC",
    ],
  },
  asia: { label: "Asia", countries: ["JP", "KR", "CN", "HK", "TW", "SG", "TH", "IN", "MY", "ID", "PH", "VN", "IL", "AE"] },
  oceania: { label: "Australia & NZ", countries: ["AU", "NZ"] },
  "latin-america": { label: "Latin America", countries: ["MX", "BR", "AR", "CL", "CO", "PE", "UY"] },
};

export const SORTS = { relevant: "Best", nearest: "Nearest first", newest: "Newest", "price-asc": "Price: low to high", "price-desc": "Price: high to low" } as const;
export type Sort = keyof typeof SORTS;

export type SearchQuery = { q?: string; region?: string; min?: string; max?: string; sort?: string; cat?: string | string[]; near?: string; within?: string; cond?: string | string[]; model?: string | string[]; style?: string | string[] };

export type SearchFilters = {
  q: string;
  words: string[];
  region: string;
  countries: string[] | null;
  min: number | null;
  max: number | null;
  sort: Sort;
  cats: string[];
  /** Conditions to show; null = all, Unknown included. */
  conditions: ConditionKey[] | null;
  /** The place to measure from; empty unless a distance is chosen. */
  near: string;
  /** Radius in `unit`; 0 = any distance (no limit). */
  within: number;
  unit: "mi" | "km";
  /** Model and style chips from a category page (either model, and any chosen style); empty = no filter. */
  models: string[];
  styles: string[];
};

export const RADII = [10, 25, 50, 100, 250, 500];
const KM_PER_MI = 1.609344;
/** Miles where people think in miles. */
export const unitFor = (country: string): "mi" | "km" => (["US", "GB", "LR", "MM"].includes(country.toUpperCase()) ? "mi" : "km");
export const toKm = (n: number, unit: "mi" | "km") => (unit === "mi" ? n * KM_PER_MI : n);
export const fromKm = (km: number, unit: "mi" | "km") => (unit === "mi" ? km / KM_PER_MI : km);

const MAX_WORDS = 8;

/** Lowercased words of 2+ characters; quotes keep a phrase together ("art deco"). */
export function searchWords(q: string): string[] {
  const out: string[] = [];
  for (const m of q.toLowerCase().matchAll(/"([^"]+)"|(\S+)/g)) {
    const w = (m[1] ?? m[2]).replace(/[%_\\]/g, "").trim();
    if (w.length >= 2 && !out.includes(w)) out.push(w);
  }
  return out.slice(0, MAX_WORDS);
}

function amount(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Region values: "" (anywhere), "near" (the viewer's own country), a key of
 * REGIONS, or a two-letter country code.
 */
export function regionCountries(region: string, viewerCountry: string): string[] | null {
  if (!region) return null;
  if (region === "near") return [viewerCountry.toUpperCase()];
  if (REGIONS[region]) return REGIONS[region].countries;
  return /^[A-Za-z]{2}$/.test(region) ? [region.toUpperCase()] : null;
}

/** A signed-in person's saved units and distance, used when the query names none. */
export type SearchDefaults = { unit?: "mi" | "km" | null; within?: number | null };

export function parseSearch(p: SearchQuery, viewerCountry: string, defaults: SearchDefaults = {}): SearchFilters {
  const q = (p.q ?? "").trim().slice(0, 200);
  let min = amount(p.min);
  let max = amount(p.max);
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  const sort = (p.sort && p.sort in SORTS ? p.sort : "relevant") as Sort;
  const region = (p.region ?? "").trim();
  const countries = regionCountries(region, viewerCountry);
  const cats = [...new Set((Array.isArray(p.cat) ? p.cat : p.cat ? [p.cat] : []).map((c) => c.trim().toLowerCase()).filter(Boolean))].slice(0, 40);
  const typedNear = (p.near ?? "").trim().slice(0, 100);
  // "Any distance" (within=any, empty, or a search that names no distance and no place) means no distance limit at all:
  // a place in the box, such as the saved home place the form starts with, never narrows the search by itself.
  // Old links with a place and no distance keep the default radius.
  // "Nearest first" with a place asks for distance, so it gets the default radius.
  const anyDistance = (p.within === "any" || p.within === "" || (p.within === undefined && !typedNear)) && !(p.sort === "nearest" && typedNear);
  const near = anyDistance ? "" : typedNear;
  const w = Number(p.within);
  const within = anyDistance ? 0 : RADII.includes(w) ? w : RADII.includes(defaults.within ?? 0) ? defaults.within! : 50;
  const finalSort = sort === "nearest" && !near ? "relevant" : sort;
  return { q, words: searchWords(q), region: countries ? region : "", countries, min, max, sort: finalSort, cats, conditions: conditionScope(p.cond), near, within, unit: defaults.unit ?? unitFor(viewerCountry), models: parseChips(p.model).slice(0, 20), styles: parseChips(p.style).slice(0, 20) };
}

/** A bound in the viewer's currency as US dollars, the unit Find.price is stored in. */
export function toUsd(value: number | null, usdPerUnit: number | undefined): number | null {
  return value === null || !usdPerUnit ? null : value * usdPerUnit;
}

/** True when a search asks for anything; an empty /search shows the form only. */
export function hasFilters(f: SearchFilters): boolean {
  return f.words.length > 0 || !!f.countries || f.min !== null || f.max !== null || f.cats.length > 0 || !!f.conditions || !!f.near;
}

/**
 * Picked category slugs to the keys and child slugs a find can match. A
 * picked parent takes in everything under it. Unknown slugs are dropped.
 */
export function categoryScope(
  all: { key: string; slug: string; parentKey: string | null }[],
  picked: string[],
): { keys: string[]; slugs: string[]; picked: string[] } | null {
  const roots = all.filter((c) => picked.includes(c.slug));
  if (!roots.length) return null;
  const keys = new Set(roots.map((c) => c.key));
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of all) if (c.parentKey && keys.has(c.parentKey) && !keys.has(c.key)) grew = !!keys.add(c.key);
  }
  return { keys: [...keys], slugs: all.filter((c) => keys.has(c.key)).map((c) => c.slug), picked: roots.map((c) => c.slug) };
}

/**
 * A followed search's identity: its query string without sort, keys in a
 * fixed order and lists sorted, so the same search followed twice is one row.
 */
export function followKey(f: SearchFilters): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q.toLowerCase());
  if (f.region) p.set("region", f.region);
  if (f.min !== null) p.set("min", String(f.min));
  if (f.max !== null) p.set("max", String(f.max));
  for (const c of [...f.cats].sort()) p.append("cat", c);
  for (const c of [...(f.conditions ?? [])].map((k) => CONDITION_SLUGS[k]).sort()) p.append("cond", c);
  if (f.models.length) p.set("model", [...f.models].sort().join(","));
  if (f.styles.length) p.set("style", [...f.styles].sort().join(","));
  if (f.near) {
    p.set("near", f.near.toLowerCase());
    p.set("within", String(f.within));
  }
  return p.toString();
}

/** A followed search in a few words: “gibson les paul” · Guitars · under $500 · within 50 mi of Oakland. */
export function followLabel(f: SearchFilters, catLabels: string[], currency: string, chipLabels: string[] = []): string {
  const money = (n: number) => `${n.toLocaleString("en-US")} ${currency}`;
  const parts = [
    f.q ? `“${f.q}”` : "",
    catLabels.slice(0, 3).join(", ") + (catLabels.length > 3 ? ` +${catLabels.length - 3}` : ""),
    chipLabels.slice(0, 4).join(", ") + (chipLabels.length > 4 ? ` +${chipLabels.length - 4}` : ""),
    f.min !== null && f.max !== null ? `${money(f.min)}–${money(f.max)}` : f.min !== null ? `over ${money(f.min)}` : f.max !== null ? `under ${money(f.max)}` : "",
    f.region && REGIONS[f.region] ? REGIONS[f.region].label : f.countries?.length === 1 ? f.countries[0] : "",
    f.conditions ? f.conditions.map((c) => CONDITION_LABELS[c]).join(", ") : "",
    f.near ? `within ${f.within} ${f.unit} of ${f.near}` : "",
  ];
  return parts.filter(Boolean).join(" · ").slice(0, 200) || "Everything";
}

export type PickerRow<T> = T & { depth: number; count?: number };

/**
 * The category picker's two parts: the categories this search has results in,
 * as a tree with each count including everything under it (ancestors come
 * along so the tree reads), then the rest of the tree. `order` is the whole tree
 * in display order. A category appears once, in the first part when it has results.
 */
export function splitPicker<T extends { key: string; parentKey: string | null }>(
  order: T[],
  counts: Map<string, number>,
): { withResults: PickerRow<T>[]; rest: PickerRow<T>[] } {
  const byKey = new Map(order.map((c) => [c.key, c]));
  const total = new Map<string, number>();
  for (const [key, n] of counts) {
    for (let k: string | null = key, hops = 0; k && byKey.has(k) && hops < 8; hops++) {
      total.set(k, (total.get(k) ?? 0) + n);
      k = byKey.get(k)!.parentKey;
    }
  }
  const depth = (key: string): number => {
    let d = 0;
    for (let k = byKey.get(key)?.parentKey ?? null; k && byKey.has(k) && d < 8; d++) k = byKey.get(k)!.parentKey;
    return d;
  };
  const withResults: PickerRow<T>[] = [];
  const rest: PickerRow<T>[] = [];
  for (const c of order) {
    const n = total.get(c.key);
    if (n) withResults.push({ ...c, depth: depth(c.key), count: n });
    else rest.push({ ...c, depth: depth(c.key) });
  }
  return { withResults, rest };
}
