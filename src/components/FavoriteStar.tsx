import { toggleFavoriteCategory } from "@/lib/favorite-actions";

/** ★ / ☆ toggle for signed-in users; renders nothing for signed-out visitors. */
export function FavoriteStar({
  categoryKey,
  label,
  isFavorite,
  signedIn,
  className = "",
}: {
  categoryKey: string;
  label: string;
  isFavorite: boolean;
  signedIn: boolean;
  className?: string;
}) {
  if (!signedIn) return null;
  return (
    <form action={toggleFavoriteCategory} className={`inline ${className}`}>
      <input type="hidden" name="key" value={categoryKey} />
      <button
        aria-pressed={isFavorite}
        aria-label={isFavorite ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
        title={isFavorite ? "Favorite: listed first in your menus" : "Add to favorites"}
        className={`text-lg leading-none ${isFavorite ? "text-amber-500" : "text-zinc-300 hover:text-amber-400 dark:text-zinc-600"}`}
      >
        {isFavorite ? "★" : "☆"}
      </button>
    </form>
  );
}
