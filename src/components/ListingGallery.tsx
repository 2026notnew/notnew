"use client";

import { useState } from "react";

/**
 * A member listing's photos: the picked one large, the rest as a strip. Every photo is in the
 * page markup, so search engines see them all; the cover is first.
 */
export function ListingGallery({ photos, title, badge }: { photos: string[]; title: string; badge?: string | null }) {
  const [i, setI] = useState(0);
  if (!photos.length) return null;
  const at = Math.min(i, photos.length - 1);
  return (
    <div className="mt-4">
      <div className="relative overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photos[at]}
          alt={photos.length > 1 ? `${title} — photo ${at + 1} of ${photos.length}` : title}
          className="mx-auto block h-auto max-h-[80vh] w-auto max-w-full"
        />
        {badge && (
          <span className="absolute left-3 top-3 rounded bg-zinc-900/85 px-3 py-1 text-sm font-semibold uppercase tracking-wide text-white">{badge}</span>
        )}
      </div>
      {photos.length > 1 && (
        <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {photos.map((u, n) => (
            <li key={u} className="shrink-0">
              <button
                type="button"
                onClick={() => setI(n)}
                aria-label={`Show photo ${n + 1}`}
                aria-current={n === at}
                className={`block h-16 w-16 overflow-hidden rounded-md border-2 sm:h-20 sm:w-20 ${n === at ? "border-zinc-900 dark:border-white" : "border-transparent opacity-70 hover:opacity-100"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt={`${title} — photo ${n + 1} of ${photos.length}`} loading={n === 0 ? "eager" : "lazy"} className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
