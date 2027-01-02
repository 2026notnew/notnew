import Link from "next/link";
import type { Metadata } from "next";
import { favoriteState, getCategories } from "@/lib/categories-db";
import { FavoriteStar } from "@/components/FavoriteStar";
import { SITE_NAME } from "@/lib/site";
import { COLLECTIONS, collectionPath } from "@/lib/collections";

export const metadata: Metadata = {
  title: `Categories — ${SITE_NAME}`,
  description: `Browse every ${SITE_NAME} vertical.`,
};

export default async function CategoriesIndexPage() {
  const [all, fav] = await Promise.all([getCategories(), favoriteState()]);
  const star = (key: string, label: string) => (
    <FavoriteStar categoryKey={key} label={label} isFavorite={fav.keys.includes(key)} signedIn={fav.signedIn} />
  );
  const top = all.filter((c) => !c.parentKey);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-3xl font-black tracking-tight">Categories</h1>
      <p className="mt-1 mb-8 text-zinc-600 dark:text-zinc-400">
        Every {SITE_NAME}{" "}vertical, curated to the same standard.
      </p>

      {/* The four live collections: two columns of two, above the tree. */}
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-500">Live collections</h2>
      <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {COLLECTIONS.map((c) => (
          <Link
            key={c.slug}
            href={collectionPath(c)}
            className="group rounded-lg border border-zinc-200 p-5 transition hover:border-zinc-400 hover:shadow-sm dark:border-zinc-800 dark:hover:border-zinc-600"
          >
            <h3 className="font-semibold text-zinc-900 group-hover:underline dark:text-zinc-100">{c.label}</h3>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{c.blurb}</p>
          </Link>
        ))}
      </div>

      {/* Down one column, then the next: an alphabetical list reads top to bottom (16 parents, two columns of 8). */}
      <div
        style={{ "--rows": Math.ceil(top.length / 2) } as React.CSSProperties}
        className="grid grid-cols-1 gap-4 sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]"
      >
        {top.map((c) => {
          const kids = all.filter((k) => k.parentKey === c.key);
          return (
            <div
              key={c.slug}
              className="rounded-lg border border-zinc-200 p-5 transition hover:border-zinc-400 hover:shadow-sm dark:border-zinc-800 dark:hover:border-zinc-600"
            >
              <div className="flex items-start justify-between gap-2">
                <Link href={`/categories/${c.slug}`} className="group">
                  <h2 className="font-semibold text-zinc-900 group-hover:underline dark:text-zinc-100">{c.label}</h2>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{c.blurb}</p>
                </Link>
                {star(c.key, c.label)}
              </div>
              {kids.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-x-3 text-sm">
                  {kids.map((k) => (
                    <span key={k.slug} className="inline-flex items-center gap-1">
                      <Link href={`/categories/${c.slug}/${k.slug}`} className="text-zinc-500 hover:underline">
                        {k.label}
                      </Link>
                      {all.some((g) => g.parentKey === k.key) && (
                        <span className="text-xs text-zinc-400">
                          (
                          {all
                            .filter((g) => g.parentKey === k.key)
                            .map((g, i) => (
                              <span key={g.slug}>
                                {i > 0 && ", "}
                                <Link href={`/categories/${c.slug}/${k.slug}/${g.slug}`} className="hover:underline">
                                  {g.label}
                                </Link>
                              </span>
                            ))}
                          )
                        </span>
                      )}
                      {star(k.key, k.label)}
                    </span>
                  ))}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}
