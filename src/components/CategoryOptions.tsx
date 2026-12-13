import type { CategoryOption } from "@/lib/categories";
import { optionGroups } from "@/lib/favorites";

/**
 * The <option>s of a category <select>: the user's favorites under a
 * "Favorites" heading, then every category as before. No favorites (or
 * signed out): the plain list.
 */
export function CategoryOptions({
  options,
  favorites = [],
  exclude,
  labelFor = (o) => o.label,
}: {
  options: CategoryOption[];
  favorites?: readonly string[];
  exclude?: string;
  labelFor?: (o: CategoryOption) => string;
}) {
  return (
    <>
      {optionGroups(options, favorites, exclude).map((g) => {
        const opts = g.options.map((o) => (
          <option key={`${g.label ?? ""}${o.key}`} value={o.key}>
            {labelFor(o)}
          </option>
        ));
        return g.label ? (
          <optgroup key={g.label} label={g.label}>
            {opts}
          </optgroup>
        ) : (
          opts
        );
      })}
    </>
  );
}
