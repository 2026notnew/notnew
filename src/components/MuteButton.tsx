import { toggleMute } from "@/lib/pref-actions";

/** Mute / unmute a category for a signed-in person; nothing for visitors. */
export function MuteButton({ categoryKey, label, muted, signedIn }: { categoryKey: string; label: string; muted: boolean; signedIn: boolean }) {
  if (!signedIn) return null;
  return (
    <form action={toggleMute} className="inline">
      <input type="hidden" name="key" value={categoryKey} />
      <button
        aria-pressed={muted}
        title={muted ? `Unmute ${label}` : `Mute ${label}: hide it from Hot Finds and other category pages (search still shows it)`}
        className={`rounded border px-2 py-0.5 text-xs font-medium ${
          muted
            ? "border-zinc-700 bg-zinc-700 text-white dark:border-zinc-300 dark:bg-zinc-300 dark:text-black"
            : "border-zinc-300 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        }`}
      >
        {muted ? "Muted" : "Mute"}
      </button>
    </form>
  );
}
