"use client";

import { useActionState, useState } from "react";
import { suggestCategoryForFind, type UserSuggestState } from "@/lib/category-actions";
import type { CategoryOption } from "@/lib/categories";

/** Signed-in users: suggest another existing category, or a new one, for this find. */
export function SuggestCategory({
  findId,
  current,
  options,
}: {
  findId: string;
  current: string;
  options: CategoryOption[];
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [state, action, pending] = useActionState<UserSuggestState, FormData>(suggestCategoryForFind, null);
  const field =
    "rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";

  if (state?.ok) return <p className="text-xs text-zinc-500">{state.ok}</p>;
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-xs text-zinc-500 hover:underline">
        Suggest a better category
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2 rounded-md border border-zinc-200 p-3 text-xs dark:border-zinc-800">
      <input type="hidden" name="findId" value={findId} />
      <div className="flex gap-3">
        <label className="flex items-center gap-1">
          <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} /> An existing category
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> A new one
        </label>
      </div>
      {mode === "existing" ? (
        <select name="to" defaultValue="" required className={field}>
          <option value="" disabled>
            Pick…
          </option>
          {options
            .filter((o) => o.key !== current)
            .map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
        </select>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input name="name" required minLength={3} maxLength={40} placeholder="New category name" className={field} />
          <select name="parent" defaultValue="" className={field}>
            <option value="">Top level (no parent)</option>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                Under {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {state?.error && <p className="text-red-600">{state.error}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className="rounded-md bg-zinc-900 px-3 py-1 font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black">
          {pending ? "Sending…" : "Suggest"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-zinc-500 hover:underline">
          Cancel
        </button>
      </div>
    </form>
  );
}
