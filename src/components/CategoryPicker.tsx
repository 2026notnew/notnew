"use client";

import { useState, useTransition } from "react";
import { moveItems } from "@/lib/category-actions";
import type { CategoryOption } from "@/lib/categories";
import { CategorySelect } from "@/components/CategorySelect";

/**
 * Staff-only: move one find ("f:id") or queue item ("q:id") to another category. Logged.
 * Picking a category saves it right away; there's no separate Move button.
 */
export function CategoryPicker({
  item,
  current,
  options,
  favorites = [],
  className = "",
}: {
  item: string;
  current: string;
  options: CategoryOption[];
  favorites?: readonly string[];
  className?: string;
}) {
  const [value, setValue] = useState(current);
  const [saved, setSaved] = useState(current);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  // The server moved it elsewhere (another tab, a bulk move): follow it.
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    setSeen(current);
    setValue(current);
    setSaved(current);
  }

  const pick = (to: string) => {
    setValue(to);
    if (!to || to === saved) return;
    setFailed(false);
    const fd = new FormData();
    fd.set("item", item);
    fd.set("to", to);
    startTransition(async () => {
      try {
        await moveItems(fd);
        setSaved(to);
      } catch {
        setFailed(true);
        setValue(saved);
      }
    });
  };

  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <CategorySelect
        name="to"
        value={value}
        onChange={pick}
        ariaLabel="Category"
        options={options}
        favorites={favorites}
        className="w-[12rem] max-w-[12rem] rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
      />
      <span aria-live="polite" className={`text-[11px] ${failed ? "text-red-600" : "text-zinc-500"}`}>
        {pending ? "Saving…" : failed ? "Failed" : ""}
      </span>
    </div>
  );
}
