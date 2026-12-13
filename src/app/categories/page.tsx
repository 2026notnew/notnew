import Link from "next/link";
import type { Metadata } from "next";
import { getCategories } from "@/lib/categories-db";

export const metadata: Metadata = {
  title: "Categories — NotNew",
  description: "Browse every NotNew vertical.",
};

export default async function CategoriesIndexPage() {
  const all = await getCategories();
  const top = all.filter((c) => !c.parentKey);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-3xl font-black tracking-tight">Categories</h1>
      <p className="mt-1 mb-8 text-zinc-600 dark:text-zinc-400">
        Every NotNew vertical, curated to the same standard.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {top.map((c) => {
          const kids = all.filter((k) => k.parentKey === c.key);
          return (
            <div
              key={c.slug}
              className="rounded-lg border border-zinc-200 p-5 transition hover:border-zinc-400 hover:shadow-sm dark:border-zinc-800 dark:hover:border-zinc-600"
            >
              <Link href={`/categories/${c.slug}`} className="group">
                <h2 className="font-semibold text-zinc-900 group-hover:underline dark:text-zinc-100">{c.label}</h2>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{c.blurb}</p>
              </Link>
              {kids.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-x-3 text-sm">
                  {kids.map((k) => (
                    <Link key={k.slug} href={`/categories/${c.slug}/${k.slug}`} className="text-zinc-500 hover:underline">
                      {k.label}
                    </Link>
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
