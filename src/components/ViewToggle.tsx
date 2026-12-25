"use client";

import { useRouter } from "next/navigation";

const COOKIE = "nn_view";

/** Tiles or list. Remembered in a cookie, so it holds on every page that lists finds. */
export function ViewToggle({ view }: { view: "tiles" | "list" }) {
  const router = useRouter();
  function choose(v: "tiles" | "list") {
    if (v === view) return;
    document.cookie = v === "list" ? `${COOKIE}=list; path=/; max-age=31536000; samesite=lax` : `${COOKIE}=; path=/; max-age=0; samesite=lax`;
    router.refresh();
  }
  const button = (v: "tiles" | "list", label: string, icon: string) => (
    <button
      type="button"
      onClick={() => choose(v)}
      aria-pressed={view === v}
      title={label}
      className={`flex items-center gap-1 px-2 py-1 ${
        view === v ? "bg-zinc-900 text-white dark:bg-white dark:text-black" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
      }`}
    >
      <span aria-hidden>{icon}</span>
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Layout" className="flex overflow-hidden rounded-md border border-zinc-300 text-xs dark:border-zinc-700">
      {button("tiles", "Tiles", "▦")}
      {button("list", "List", "☰")}
    </div>
  );
}
