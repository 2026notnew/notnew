import { toggleCollectionPref } from "@/lib/collection-pref-actions";

/** ★ and Mute for a live collection; nothing for signed-out visitors. Same look as the category buttons. */
export function CollectionPrefButtons({ slug, label, favorite, muted, signedIn }: { slug: string; label: string; favorite: boolean; muted: boolean; signedIn: boolean }) {
  if (!signedIn) return null;
  return (
    <>
      <form action={toggleCollectionPref} className="inline">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="state" value="FAVORITE" />
        <button
          aria-pressed={favorite}
          aria-label={favorite ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
          title={favorite ? "Favorite: listed first in your menus" : "Add to favorites"}
          className={`text-lg leading-none ${favorite ? "text-amber-500" : "text-zinc-300 hover:text-amber-400 dark:text-zinc-600"}`}
        >
          {favorite ? "★" : "☆"}
        </button>
      </form>
      <form action={toggleCollectionPref} className="inline">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="state" value="MUTED" />
        <button
          aria-pressed={muted}
          title={muted ? `Unmute ${label}` : `Mute ${label}: dim it in your menu`}
          className={`rounded border px-2 py-0.5 text-xs font-medium ${
            muted
              ? "border-zinc-700 bg-zinc-700 text-white dark:border-zinc-300 dark:bg-zinc-300 dark:text-black"
              : "border-zinc-300 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          }`}
        >
          {muted ? "Muted" : "Mute"}
        </button>
      </form>
    </>
  );
}
