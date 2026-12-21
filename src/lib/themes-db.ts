/**
 * The live theme list: the Theme table, in position order, swapped into
 * children.ts so every themeOf() caller sees it. Read at most once a minute.
 */
import type { PrismaClient } from "@prisma/client";
import { CONFIG_THEMES, currentThemes, setThemes, type ThemeRule } from "./children";
import { withBrandKeywords } from "./watch-brands";

let loadedAt = 0;

export async function loadThemes(db: Pick<PrismaClient, "theme">, opts: { fresh?: boolean } = {}): Promise<ThemeRule[]> {
  if (!opts.fresh && Date.now() - loadedAt < 60_000) return currentThemes();
  // Watch makers' spellings live in config/watch-brands.json and join their Theme rows here.
  const rows = withBrandKeywords(await db.theme.findMany({ orderBy: { position: "asc" }, select: { theme: true, keywords: true } }));
  setThemes(rows);
  loadedAt = Date.now();
  return rows.length ? rows : CONFIG_THEMES;
}

/** Add themes at the end of the list (so older themes keep first claim); skips names already there. */
export async function addThemes(
  db: Pick<PrismaClient, "theme">,
  rules: ThemeRule[],
  source: "config" | "words" | "claude" | "staff",
): Promise<string[]> {
  const existing = await db.theme.findMany({ select: { theme: true, position: true } });
  const names = new Set(existing.map((t) => t.theme));
  let pos = existing.reduce((m, t) => Math.max(m, t.position), -1);
  const added: string[] = [];
  for (const r of rules) {
    const theme = r.theme.trim().toLowerCase();
    const keywords = [...new Set(r.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2))];
    if (!theme || !keywords.length || names.has(theme)) continue;
    await db.theme.create({ data: { theme, keywords, source, position: ++pos } });
    names.add(theme);
    added.push(theme);
  }
  if (added.length) loadedAt = 0;
  return added;
}
