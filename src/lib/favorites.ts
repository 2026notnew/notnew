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
