/**
 * Style chips across the design families (config/styles.json): every style whose keywords
 * appear in an item's title or seller description. Pure apart from the config.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasKeyword, words } from "./posters.ts";

export type Style = { slug: string; label: string; keywords: string[] };
type StyleConfig = { scope: string[]; styles: Style[] };

export const STYLE_CONFIG: StyleConfig = JSON.parse(readFileSync(join(process.cwd(), "config", "styles.json"), "utf8"));

export function stylesOf(title: string, sellerText: string | null = null, styles: Style[] = STYLE_CONFIG.styles): string[] {
  const text = words(`${title} ${sellerText ?? ""}`);
  return styles.filter((s) => s.keywords.some((k) => hasKeyword(text, k))).map((s) => s.slug);
}

/** True when a category is one of the style scope's families or under one. */
export function inStyleScope(key: string, parentOf: (k: string) => string | null, scope: string[] = STYLE_CONFIG.scope): boolean {
  for (let k: string | null = key; k; k = parentOf(k)) if (scope.includes(k)) return true;
  return false;
}
