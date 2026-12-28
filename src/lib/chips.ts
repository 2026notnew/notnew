/**
 * Multi-select chips on a category page. ?model=submariner,gmt-master&style=mid-century
 * means: either model (OR inside a filter) and that style (AND across filters).
 * Pure; the page, the query and the chip links all go through here.
 */

/** The slugs a query value names: comma-separated, trimmed, no blanks or repeats. */
export function parseChips(value: string | string[] | null | undefined): string[] {
  const parts = (Array.isArray(value) ? value : [value ?? ""]).flatMap((v) => v.split(","));
  return [...new Set(parts.map((p) => p.trim()).filter(Boolean))];
}

/** Keep only the slugs that exist for this page, in their order of appearance; unknown ones are ignored. */
export function knownChips(selected: string[], known: string[]): string[] {
  return selected.filter((s) => known.includes(s));
}

/** Clicking a chip adds it, or removes it when it is already on. */
export function toggleChip(selected: string[], slug: string): string[] {
  return selected.includes(slug) ? selected.filter((s) => s !== slug) : [...selected, slug];
}

/** A category address with the chosen models and styles, sort and page; an empty or default one leaves its parameter out. */
export function chipHref(base: string, q: { model: string[]; style: string[]; sort?: string; page?: number }): string {
  const p: string[] = [];
  // Sorted, so one set of chips has one address however it was picked (a crawler sees one URL, not every order).
  const model = [...q.model].sort();
  const style = [...q.style].sort();
  if (model.length) p.push(`model=${model.map(encodeURIComponent).join(",")}`);
  if (style.length) p.push(`style=${style.map(encodeURIComponent).join(",")}`);
  if (q.sort && q.sort !== "best") p.push(`sort=${encodeURIComponent(q.sort)}`);
  if (q.page && q.page > 1) p.push(`page=${q.page}`);
  return p.length ? `${base}?${p.join("&")}` : base;
}

/** A query string with a model chip added (an old model category's address lands on its chip); chips already chosen stay. */
export function withModel(query: string, model: string | null): string {
  if (!model) return query;
  const p = new URLSearchParams(query);
  if (!p.get("model")) p.set("model", model);
  return `?${p.toString().replace(/%2C/gi, ",")}`;
}
