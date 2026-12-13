import Link from "next/link";
import { FindCard } from "@/components/FindCard";
import { FavoriteStar } from "@/components/FavoriteStar";
import { viewerIsStaff } from "@/lib/auth";
import { getFindsInCategory } from "@/lib/queries";
import { descendantKeys, type CategoryRow } from "@/lib/categories";
import { favoriteState, getCategories } from "@/lib/categories-db";

/** One category page: the node, its children as filters, and everything under it. */
export async function CategoryView({ node }: { node: CategoryRow }) {
  const [all, fav] = await Promise.all([getCategories(), favoriteState()]);
  const parent = node.parentKey ? all.find((c) => c.key === node.parentKey) : undefined;
  // Filters are the node's own children; on a child page, its siblings.
  const base = parent ?? node;
  const kids = all.filter((c) => c.parentKey === base.key);
  const keys = descendantKeys(all, node.key);
  const slugs = all.filter((c) => keys.includes(c.key)).map((c) => c.slug);
  const finds = await getFindsInCategory(keys, slugs, 48, await viewerIsStaff());
  // "Rock Posters" reads well for Posters' children; elsewhere the child's own label.
  const label = parent?.key === "POSTERS" ? `${node.label} ${parent.label}` : node.label;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        {parent && (
          <Link href={`/categories/${parent.slug}`} className="text-sm text-zinc-500 hover:underline">
            ← {parent.label}
          </Link>
        )}
        <h1 className="flex items-center gap-2 text-3xl font-black tracking-tight">
          {label}
          <FavoriteStar categoryKey={node.key} label={label} isFavorite={fav.keys.includes(node.key)} signedIn={fav.signedIn} />
        </h1>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{node.blurb || parent?.blurb}</p>
        {kids.length > 0 && (
          <nav className="mt-4 flex flex-wrap gap-2 text-sm">
            {[{ key: base.key, slug: "", label: `All ${base.label.toLowerCase()}` }, ...kids].map((c) => {
              const active = c.key === node.key;
              return (
                <Link
                  key={c.key}
                  href={`/categories/${base.slug}${c.slug ? `/${c.slug}` : ""}`}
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
