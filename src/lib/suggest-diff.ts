/**
 * What a suggestion run changes, worked out before writing. Pure; tested in
 * scripts/listing-status.test.mjs.
 */
export type PrevSuggestion = { theme: string; status: "OPEN" | "CREATED" | "DISMISSED"; count: number };

/**
 * newlyShown: themes that now appear on /admin/categories and didn't before:
 * never suggested, or open but under the threshold last time. Dismissed and
 * created ones never come back. dropped: open ones that fell under it.
 */
export function suggestionDiff(prev: PrevSuggestion[], foundThemes: string[], threshold: number) {
  const byTheme = new Map(prev.map((p) => [p.theme, p]));
  const found = new Set(foundThemes);
  const newlyShown = foundThemes.filter((t) => {
    const p = byTheme.get(t);
    return !p || (p.status === "OPEN" && p.count < threshold);
  });
  const dropped = prev.filter((p) => p.status === "OPEN" && p.count >= threshold && !found.has(p.theme)).map((p) => p.theme);
  return { newlyShown, dropped };
}
