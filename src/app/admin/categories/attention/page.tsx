import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, pathLabel } from "@/lib/categories";
import { getCategories } from "@/lib/categories-db";
import { categoryCounts, nearDuplicates } from "@/lib/category-admin";

export const metadata: Metadata = { title: "Categories needing attention — NotNew" };

export default async function AttentionPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requireStaff();
  const kind = (await searchParams).kind === "duplicates" ? "duplicates" : "empty";
  const all = await getCategories();
  const counts = await categoryCounts(all);
  const link = (key: string) => (
    <Link href={`/admin/categories/${key}`} className="hover:underline">
      {pathLabel(all, key)}
    </Link>
  );
  const groups =
    kind === "empty"
      ? all.filter((c) => c.key !== DEFAULT_CATEGORY && counts.total(c.key) === 0).map((c) => [c])
      : nearDuplicates(all);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-6">
        <Link href="/admin/categories" className="text-sm text-zinc-500 hover:underline">
          ← Categories
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight">
          {kind === "empty" ? "Empty categories" : "Near-duplicate categories"} ({groups.length})
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          {kind === "empty"
            ? "No live finds or queue items in them or anything under them."
            : "Labels that read the same once case, “&”, punctuation and a plural s are ignored."}
        </p>
      </header>
      <ul className="rounded-lg border border-zinc-200 px-3 text-sm dark:border-zinc-800">
        {groups.map((g) => (
          <li key={g[0].key} className="border-b border-zinc-100 py-2 last:border-0 dark:border-zinc-900">
            {g.map((c, i) => (
              <span key={c.key}>
                {i > 0 && <span className="text-zinc-400"> · </span>}
                {link(c.key)} <span className="text-xs text-zinc-400">({counts.total(c.key)})</span>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </main>
  );
}
