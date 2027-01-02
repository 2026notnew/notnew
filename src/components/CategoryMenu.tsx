"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { COLLECTIONS, collectionPath } from "@/lib/collections";

type Item = { slug: string; label: string };

/** Browse menu: the user's favorites (any level) as chips, then the top-level categories. */
export function CategoryMenu({
  categories,
  favorites = [],
  favoriteCollections = [],
  mutedCollections = [],
}: {
  categories: Item[];
  favorites?: Item[];
  favoriteCollections?: string[]; // starred collection slugs: chips beside the favorite categories
  mutedCollections?: string[]; // muted collection slugs: stay listed, dimmed
}) {
  const starred = COLLECTIONS.filter((c) => favoriteCollections.includes(c.slug));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-1 text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        Categories
        <span className={`text-xs transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>

      {open && (
        // Two columns read down (8 and 8 of the 16 parents), favorites as chips on top,
        // and the list scrolls inside the menu if the window is short anyway.
        <div
          role="menu"
          style={{ maxHeight: "calc(100dvh - 5rem)" }}
          className="absolute left-0 top-full z-50 mt-2 flex w-[min(32rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
        >
          {(favorites.length > 0 || starred.length > 0) && (
            <div className="flex max-h-24 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
              <span aria-hidden className="text-amber-500">★</span>
              {favorites.map((c) => (
                <Link
                  key={`fav-${c.slug}`}
                  href={`/categories/${c.slug}`}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="rounded-full border border-zinc-300 px-2.5 py-0.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
                >
                  {c.label}
                </Link>
              ))}
              {starred.map((c) => (
                <Link
                  key={`favc-${c.slug}`}
                  href={collectionPath(c)}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="rounded-full border border-zinc-300 px-2.5 py-0.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
                >
                  {c.label}
                </Link>
              ))}
            </div>
          )}
          <div
            style={{ "--rows": Math.ceil(categories.length / 2) } as React.CSSProperties}
            className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto overscroll-contain py-1 sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]"
          >
            {categories.map((c) => (
              <Link
                key={c.slug}
                href={`/categories/${c.slug}`}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block truncate px-4 py-1.5 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-900"
              >
                {c.label}
              </Link>
            ))}
          </div>
          {/* Live collections: not categories, so set apart under a hairline and a muted label. */}
          <div className="shrink-0 border-t border-zinc-100 pb-1 pt-2 dark:border-zinc-800">
            <p className="px-4 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Live collections</p>
            <div className="grid grid-cols-1 sm:grid-cols-2">
              {COLLECTIONS.map((c) => (
                <Link
                  key={c.slug}
                  href={collectionPath(c)}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`block truncate px-4 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 ${mutedCollections.includes(c.slug) ? "text-zinc-400 dark:text-zinc-600" : "text-zinc-700 dark:text-zinc-300"}`}
                >
                  {c.label}
                  {mutedCollections.includes(c.slug) && <span className="ml-1.5 text-xs font-normal">muted</span>}
                </Link>
              ))}
            </div>
          </div>
          <Link
            href="/categories"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block shrink-0 border-t border-zinc-100 px-4 py-2 text-sm font-medium text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            Browse all →
          </Link>
        </div>
      )}
    </div>
  );
}
