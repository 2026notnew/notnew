/**
 * Favorite categories first. Pure; used by every category menu and picker.
 * The full list stays below as it was, so the tree reads the same.
 */
export function splitFavorites<T extends { key: string }>(all: T[], favoriteKeys: readonly string[]): { favorites: T[]; rest: T[] } {
  const fav = new Set(favoriteKeys);
  return { favorites: all.filter((c) => fav.has(c.key)), rest: all };
}

/**
 * A category <select>'s groups: "Favorites" then "All categories" when the
 * user has favorites among what's shown; otherwise one plain unlabeled list.
 */
export function optionGroups<T extends { key: string }>(
  all: T[],
  favoriteKeys: readonly string[],
  exclude?: string,
): { label: string | null; options: T[] }[] {
  const shown = exclude ? all.filter((c) => c.key !== exclude) : all;
  const { favorites, rest } = splitFavorites(shown, favoriteKeys);
  return favorites.length
    ? [
        { label: "Favorites", options: favorites },
        { label: "All categories", options: rest },
      ]
    : [{ label: null, options: shown }];
}

/**
 * What a person's muted categories hide: each muted category and everything
 * under it, as keys (a find's main category) and slugs (its child tags).
 * Viewing a muted category, or one under it, hides nothing: they went there
 * on purpose. Null when nothing is hidden.
 */
export function mutedScope(
  all: readonly { key: string; slug: string; parentKey: string | null }[],
  mutedKeys: readonly string[],
  viewingKey: string | null = null,
): { keys: string[]; slugs: string[] } | null {
  if (!mutedKeys.length) return null;
  const parent = new Map(all.map((c) => [c.key, c.parentKey]));
  const under = (key: string, root: string) => {
    for (let k: string | null | undefined = key; k; k = parent.get(k)) if (k === root) return true;
    return false;
  };
  if (viewingKey && mutedKeys.some((m) => under(viewingKey, m))) return null;
  const hidden = all.filter((c) => mutedKeys.some((m) => under(c.key, m)));
  return hidden.length ? { keys: hidden.map((c) => c.key), slugs: hidden.map((c) => c.slug) } : null;
}
