import Link from "next/link";
import { FindCard } from "@/components/FindCard";
import { getFindsByCategory } from "@/lib/queries";
import type { CATEGORIES } from "@/lib/categories";
import { POSTER_CHILDREN } from "@/lib/posters";

type Cat = (typeof CATEGORIES)[number];

export async function CategoryView({ category, sub }: { category: Cat; sub?: string }) {
  const child = sub ? POSTER_CHILDREN.find((c) => c.slug === sub) : undefined;
  const finds = await getFindsByCategory(category.value, child?.slug);
  const label = child ? `${child.label} ${category.label}` : category.label;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        {child && (
          <Link href={`/categories/${category.slug}`} className="text-sm text-zinc-500 hover:underline">
            ← {category.label}
          </Link>
        )}
        <h1 className="text-3xl font-black tracking-tight">{label}</h1>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{child?.blurb ?? category.blurb}</p>
        {category.value === "POSTERS" && (
          <nav className="mt-4 flex flex-wrap gap-2 text-sm">
            {[{ slug: "", label: "All posters" }, ...POSTER_CHILDREN].map((c) => {
              const active = (child?.slug ?? "") === c.slug;
              return (
                <Link
                  key={c.slug || "all"}
                  href={`/categories/posters${c.slug ? `/${c.slug}` : ""}`}
                  className={`rounded-full border px-3 py-1 ${
                    active
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black"
                      : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  }`}
                >
                  {c.label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {finds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 py-20 text-center text-zinc-500 dark:border-zinc-700">
          No finds in {label} yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {finds.map((find) => (
            <FindCard key={find.id} find={find} />
          ))}
        </div>
      )}
    </main>
  );
}
