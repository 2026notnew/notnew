import { toggleSavedFind } from "@/lib/pref-actions";

/** ♡ / ♥ watchlist toggle; renders nothing for signed-out visitors (saved undefined). */
export function SaveFindButton({ findId, saved, withLabel = false }: { findId: string; saved: boolean | undefined; withLabel?: boolean }) {
  if (saved === undefined) return null;
  return (
    <form action={toggleSavedFind} className="inline">
      <input type="hidden" name="findId" value={findId} />
      <button
        aria-pressed={saved}
        aria-label={saved ? "Remove from saved finds" : "Save this find"}
        title={saved ? "Saved: on your Account page" : "Save this find"}
        className={`leading-none ${saved ? "text-rose-600" : "text-zinc-400 hover:text-rose-500"}`}
      >
        {saved ? "♥" : "♡"}
        {withLabel && <span className="ml-1 text-sm">{saved ? "Saved" : "Save"}</span>}
      </button>
    </form>
  );
}
