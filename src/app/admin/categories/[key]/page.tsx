import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CategorySelect } from "@/components/CategorySelect";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Pager, PAGE_SIZE, pageNumber } from "@/components/admin/ModerationLists";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, ancestorsOf, descendantKeys, pathLabel } from "@/lib/categories";
import { favoriteCategoryKeys, getCategories } from "@/lib/categories-db";
import { categoryCounts } from "@/lib/category-admin";
import { mergeCategory, moveItems, nestCategory, renameCategory } from "@/lib/category-actions";

export const metadata: Metadata = { title: "Category — Moderation — NotNew" };

const input =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";
const btn =
  "rounded-md border border-zinc-300 px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const h2 = "mb-2 text-sm font-bold uppercase tracking-wider text-zinc-500";

export default async function CategoryAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  await requireStaff();
  const { key } = await params;
  const page = pageNumber((await searchParams).page);
  const all = await getCategories();
  const c = all.find((x) => x.key === decodeURIComponent(key));
  if (!c) notFound();

  const findWhere = { category: c.key, status: { not: "REJECTED" as const } };
  const queueWhere = { category: c.key, status: { in: ["POOL" as const, "QUEUED" as const] } };
  const [counts, findCount, queueCount, favorites] = await Promise.all([
    categoryCounts(all),
    prisma.find.count({ where: findWhere }),
    prisma.queueItem.count({ where: queueWhere }),
    favoriteCategoryKeys(),
  ]);
  // Finds first, then queue items, 25 a page across both.
  const offset = (page - 1) * PAGE_SIZE;
  const findSkip = Math.min(offset, findCount);
  const findTake = Math.max(0, Math.min(PAGE_SIZE, findCount - offset));
  const queueSkip = Math.max(0, offset - findCount);
  const queueTake = PAGE_SIZE - findTake;
  const [finds, queue] = await Promise.all([
    findTake > 0
      ? prisma.find.findMany({ where: findWhere, orderBy: { createdAt: "desc" }, skip: findSkip, take: findTake, select: { id: true, title: true, status: true } })
      : [],
    queueTake > 0
      ? prisma.queueItem.findMany({ where: queueWhere, orderBy: { queuedAt: "desc" }, skip: queueSkip, take: queueTake, select: { id: true, title: true } })
      : [],
  ]);
  const items = [
    ...finds.map((f) => ({ v: `f:${f.id}`, href: `/admin/finds/${f.id}/edit`, title: f.title, tag: `find · ${f.status.toLowerCase()}` })),
    ...queue.map((q) => ({ v: `q:${q.id}`, href: null, title: q.title, tag: "queue" })),
  ];

  const opts = all.map((x) => ({ key: x.key, label: pathLabel(all, x.key) }));
  const own = descendantKeys(all, c.key);
  const elsewhere = opts.filter((o) => !own.includes(o.key));
  const children = all.filter((x) => x.parentKey === c.key);
  const crumbs = ancestorsOf(all, c.key).filter((a) => a.key !== c.key);
  const here = `/admin/categories/${c.key}`;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-6">
        <Link href="/admin/categories" className="text-sm text-zinc-500 hover:underline">
          ← Categories
        </Link>
        <p className="mt-1 text-xs text-zinc-500">
          {crumbs.map((a) => (
            <span key={a.key}>
              <Link href={`/admin/categories/${a.key}`} className="hover:underline">
                {a.label}
              </Link>{" "}
              ›{" "}
            </span>
          ))}
        </p>
        <h1 className="text-3xl font-black tracking-tight">{c.label}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {counts.total(c.key)} items
          {counts.total(c.key) !== counts.own(c.key) && ` (${counts.own(c.key)} directly here)`} · /{c.slug}
          {c.theme && ` · theme ${c.theme}`}
        </p>
        {children.length > 0 && (
          <p className="mt-2 text-xs text-zinc-500">
            Under it:{" "}
            {children.map((k, i) => (
              <span key={k.key}>
                {i > 0 && " · "}
                <Link href={`/admin/categories/${k.key}`} className="hover:underline">
                  {k.label}
                </Link>{" "}
                ({counts.total(k.key)})
              </span>
            ))}
          </p>
        )}
      </header>

      <section className="mb-8 flex flex-col gap-3 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
        <form action={renameCategory} className="flex flex-wrap items-center gap-2">
          <span className="w-20 text-xs font-semibold text-zinc-500">Rename</span>
          <input type="hidden" name="key" value={c.key} />
          <input name="label" defaultValue={c.label} aria-label="Name" className={`${input} w-44`} />
          <input name="slug" defaultValue={c.slug} aria-label="Slug" className={`${input} w-36`} />
          <input name="blurb" defaultValue={c.blurb} aria-label="Blurb" placeholder="Blurb" className={`${input} min-w-48 flex-1`} />
          <button className={btn}>Save</button>
        </form>
        <form action={nestCategory} className="flex flex-wrap items-center gap-2">
          <span className="w-20 text-xs font-semibold text-zinc-500">Nest under</span>
          <input type="hidden" name="key" value={c.key} />
          <CategorySelect name="parentKey" defaultValue={c.parentKey ?? ""} empty="Top level" ariaLabel="Parent" options={elsewhere} favorites={favorites} className={`${input} w-64`} />
          <button className={btn}>Move</button>
        </form>
        {c.key !== DEFAULT_CATEGORY && (
          <form action={mergeCategory} className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-xs font-semibold text-zinc-500">Merge into</span>
            <input type="hidden" name="key" value={c.key} />
            <input type="hidden" name="from" value="page" />
            <CategorySelect name="into" required placeholder="Pick…" ariaLabel="Merge into" options={elsewhere} favorites={favorites} className={`${input} w-64`} />
            <ConfirmButton
              message={`Merge ${c.label} into the chosen category? Its items, saved searches and sub-categories move there and ${c.label} is removed.`}
              className={btn}
            >
              Merge
            </ConfirmButton>
          </form>
        )}
      </section>

      <section>
        <h2 className={h2}>
          Items directly here ({findCount + queueCount})
        </h2>
        {items.length === 0 ? (
          <p className="text-sm text-zinc-500">None.</p>
        ) : (
          <form action={moveItems}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span>Move ticked to</span>
              <CategorySelect name="to" required placeholder="Pick…" ariaLabel="Move to" options={opts} exclude={c.key} favorites={favorites} className={`${input} w-64`} />
              <button className={btn}>Move</button>
            </div>
            <ul className="rounded-md border border-zinc-200 text-sm dark:border-zinc-800">
              {items.map((it) => (
                <li key={it.v} className="flex items-center gap-2 border-b border-zinc-100 px-3 py-1.5 last:border-0 dark:border-zinc-900">
                  <input type="checkbox" name="item" value={it.v} aria-label={it.title} />
                  {it.href ? (
                    <Link href={it.href} className="min-w-0 flex-1 truncate hover:underline">
                      {it.title}
                    </Link>
                  ) : (
                    <span className="min-w-0 flex-1 truncate">{it.title}</span>
                  )}
                  <span className="text-xs text-zinc-400">{it.tag}</span>
                </li>
              ))}
            </ul>
          </form>
        )}
        <Pager page={page} total={findCount + queueCount} href={(n) => (n > 1 ? `${here}?page=${n}` : here)} />
      </section>
    </main>
  );
}
