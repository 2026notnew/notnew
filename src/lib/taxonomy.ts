/**
 * eBay-style names and parents for suggested categories (config/taxonomy.json):
 * "ring" -> Rings under Jewelry. Pure apart from reading the config.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { words } from "./posters.ts";

export type TaxEntry = { label: string; parent: string; keywords: string[] };

export const TAXONOMY: TaxEntry[] = JSON.parse(
  readFileSync(join(process.cwd(), "config", "taxonomy.json"), "utf8"),
).entries;

/** The entry a theme names, by its whole wording ("ring", "rings", "fountain pen"). */
export function taxonomyFor(theme: string, entries: TaxEntry[] = TAXONOMY): TaxEntry | null {
  const t = words(theme).trim();
  for (const e of entries) {
    if (words(e.label).trim() === t || e.keywords.some((k) => words(k).trim() === t)) return e;
  }
  return null;
}
