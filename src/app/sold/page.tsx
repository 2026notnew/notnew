import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { FindCard } from "@/components/FindCard";
import { prisma } from "@/lib/prisma";
import { viewerIsStaff } from "@/lib/auth";
import { findCardSelect, listable } from "@/lib/queries";
import { getCategories } from "@/lib/categories-db";
import { descendantKeys } from "@/lib/categories";
import { getAccount, muteFilter } from "@/lib/prefs";
import { SITE_NAME } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Too Late: sold finds · ${SITE_NAME}`,
  description: "Finds that sold or left their shop: what they looked like and what was asked.",
};

const PER_PAGE = 48;

/** Sold, or gone from the shop: what the archive holds. */
const gone: Prisma.FindWhereInput = { OR: [{ availability: { in: ["SOLD", "EXPIRED"] } }, { sourceGoneAt: { not: null } }] };

export default async function SoldPage({ searchParams }: { searchParams: Promise<{ cat?: string; page?: string }> }) {
  const [p, staff, account, all, hide] = await Promise.all([searchParams, viewerIsStaff(), getAccount(), getCategories(), muteFilter()]);
  const families = all.filter((c) => !c.parentKey);
  const family = families.find((c) => c.slug === p.cat) ?? null;
  const page = Math.max(1, Math.min(100, Number(p.page) || 1));
  const base = { ...listable(staff), ...gone, ...hide };

  // Counts per family, from per-category counts: one query instead of thirty-odd.
  const byCat = await prisma.find.groupBy({ by: ["category"], where: base, _count: { _all: true } });
  const rootOf = new Map<string, string>();
  for (const c of all) {
    let k: string | null = c.key;
    for (let n = 0; k && n < 6; n++) {
      const up: string | null = all.find((x) => x.key === k)?.parentKey ?? null;
      if (!up) break;
      k = up;
    }
    rootOf.set(c.key, k ?? c.key);
  }
  const perFamily = new Map<string, number>();
  for (const r of byCat) {
    const root = rootOf.get(r.category) ?? r.category;
    perFamily.set(root, (perFamily.get(root) ?? 0) + r._count._all);
  }
  const total = [...perFamily.values()].reduce((a, b) => a + b, 0);

  const where: Prisma.FindWhereInput = family
    ? { ...base, AND: [{ OR: [{ category: { in: descendantKeys(all, family.key) } }, { alsoIn: { some: { categoryKey: { in: descendantKeys(all, family.key) } } } }] }] }
    : base;
  const [count, finds] = await Promise.all([
    family ? prisma.find.count({ where }) : Promise.resolve(total),
    prisma.find.findMany({
      where,
      orderBy: [{ sourceGoneAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      select: findCardSelect,
    }),
  ]);
  const pages = Math.ceil(count / PER_PAGE);
  const href = (cat: string | null, pg = 1) => {
    const q = new URLSearchParams({ ...(cat ? { cat } : {}), ...(pg > 1 ? { page: String(pg) } : {}) }).toString();
    return q ? `/sold?${q}` : "/sold";
  };
  const chip = "rounded-full border px-3 py-1 text-sm";

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-black tracking-tight">Too Late</h1>
      <p className="mb-5 mt-1 max-w-2xl text-sm text-zinc-500">
        {total.toLocaleString()} finds that sold or left their shop, newest first. Useful for what things go for, and for what to watch out for next time.
      </p>
      <nav className="mb-6 flex flex-wrap gap-2" aria-label="Categories">
        <Link href={href(null)} className={`${chip} ${!family ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}>
          All
        </Link>
        {families
          .filter((c) => perFamily.get(c.key))
          .sort((a, b) => (perFamily.get(b.key) ?? 0) - (perFamily.get(a.key) ?? 0))
          .map((c) => (
            <Link
              key={c.key}
              href={href(c.slug)}
              className={`${chip} ${family?.key === c.key ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}
            >
              {c.label} <span className="opacity-60">{perFamily.get(c.key)}</span>
            </Link>
          ))}
      </nav>
      {finds.length === 0 ? (
        <p className="text-sm text-zinc-500">Nothing here yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {finds.map((find) => (
            <FindCard key={find.id} find={find} saved={account?.saved.has(find.id)} />
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-4 text-sm" aria-label="Pages">
          {page > 1 && <Link href={href(family?.slug ?? null, page - 1)} className="underline underline-offset-2">← Newer</Link>}
          <span className="text-zinc-500">
            Page {page} of {Math.min(pages, 100)}
          </span>
          {page < Math.min(pages, 100) && <Link href={href(family?.slug ?? null, page + 1)} className="underline underline-offset-2">Older →</Link>}
        </nav>
      )}
    </main>
  );
}
