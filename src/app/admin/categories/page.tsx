import Link from "next/link";
import type { Metadata } from "next";
import { CategorySelect } from "@/components/CategorySelect";
import { PendingButton } from "@/components/PendingButton";
import { Pager, PAGE_SIZE, pageNumber } from "@/components/admin/ModerationLists";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, pathLabel } from "@/lib/categories";
import { favoriteCategoryKeys, getCategories } from "@/lib/categories-db";
import { categoryCounts, nearDuplicates } from "@/lib/category-admin";
import { SUGGEST } from "@/lib/children";
import {
  acceptSuggestion,
  checkForNewCategories,
  createCategory,
  decideUserSuggestion,
  dismissSuggestion,
} from "@/lib/category-actions";

export const metadata: Metadata = { title: "Categories — Moderation — NotNew" };

/** How many of each needs-attention list show before "See all". */
const ATTENTION = 10;
const LOG_SHOWN = 5;

const input =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";
const btn =
  "rounded-md border border-zinc-300 px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const go = "rounded-md bg-green-600 px-3 py-1 text-xs font-semibold text-white hover:bg-green-500";
const h2 = "text-sm font-bold uppercase tracking-wider text-zinc-500";
const row = "border-b border-zinc-100 py-2 last:border-0 dark:border-zinc-900";

type Params = { checked?: string; q?: string; open?: string; sp?: string; up?: string };

export default async function CategoriesAdminPage({ searchParams }: { searchParams: Promise<Params> }) {
  const staff = await requireStaff();
  const params = await searchParams;
  const { checked } = params;
  const q = (params.q ?? "").trim();
  const sp = pageNumber(params.sp);
  const up = pageNumber(params.up);
  const all = await getCategories();

  const openWhere = { status: "OPEN" as const, count: { gt: 0 } };
  const [counts, suggestions, suggestionCount, userRows, userCount, logs] = await Promise.all([
    categoryCounts(all),
    prisma.categorySuggestion.findMany({
      where: openWhere,
      orderBy: [{ count: "desc" }, { theme: "asc" }],
      take: PAGE_SIZE,
      skip: (sp - 1) * PAGE_SIZE,
    }),
    prisma.categorySuggestion.count({ where: openWhere }),
    prisma.userCategorySuggestion.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "asc" },
      take: PAGE_SIZE,
      skip: (up - 1) * PAGE_SIZE,
      include: { find: { select: { id: true, title: true, category: true } }, user: { select: { username: true } } },
    }),
    prisma.userCategorySuggestion.count({ where: { status: "OPEN" } }),
    prisma.categoryLog.findMany({ orderBy: { createdAt: "desc" }, take: LOG_SHOWN }),
  ]);
  const favorites = userRows.some((r) => !r.targetKey) ? await favoriteCategoryKeys() : [];
  const opts = all.map((c) => ({ key: c.key, label: pathLabel(all, c.key) }));
  const labelOfKey = (k: string | null) => (k ? (all.some((c) => c.key === k) ? pathLabel(all, k) : k) : "");
  const qs = (p: Partial<Params>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: params.q, open: params.open, sp: params.sp, up: params.up, ...p }))
      if (v) u.set(k, v);
    const s = u.toString();
    return `/admin/categories${s ? `?${s}` : ""}`;
  };

  // Needs attention.
  const empty = all.filter((c) => c.key !== DEFAULT_CATEGORY && counts.total(c.key) === 0);
  const dupes = nearDuplicates(all);
  const feeder = counts.own(DEFAULT_CATEGORY);

  // The tree: top level, one branch open; or every match for a search.
  const kids = (key: string) => all.filter((c) => c.parentKey === key);
  const top = all.filter((c) => !c.parentKey);
  const ql = q.toLowerCase();
  const matches = q ? all.filter((c) => c.label.toLowerCase().includes(ql) || c.slug.includes(ql)) : [];
  const openKey = top.some((c) => c.key === params.open) ? params.open : undefined;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-8">
        <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
          ← Moderation
        </Link>
        <h1 className="text-3xl font-black tracking-tight">Categories</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Signed in as {staff.username}. {all.length} categories. Every change is{" "}
          <Link href="/admin/categories/log" className="underline">
            logged
          </Link>
          .
        </p>
      </header>

      {/* ------------------------------------------------------------ to approve */}
      <section className="mb-10">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className={h2}>New categories to approve ({suggestionCount})</h2>
          <form action={checkForNewCategories}>
            <PendingButton className={btn} pendingText="Checking…">
              Check for new categories
            </PendingButton>
          </form>
        </div>
        {checked && (
          <p role="status" className="mb-3 rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
            {checked === "busy"
              ? "A check is already running. Try again in a minute."
              : checked === "0"
                ? "Checked just now: no new suggestions."
                : `Checked just now: ${checked} new ${checked === "1" ? "suggestion" : "suggestions"}.`}
          </p>
        )}
        <p className="mb-2 text-xs text-zinc-500">
          Found nightly ({SUGGEST.threshold}+ items). Approve creates the category and moves its items in. Dismiss is
          for good: that exact name in that place won&apos;t be suggested again.
        </p>
        {suggestions.length === 0 ? (
          <p className="text-sm text-zinc-500">None right now.</p>
        ) : (
          <ul className="rounded-lg border border-zinc-200 px-3 dark:border-zinc-800">
            {suggestions.map((s) => (
              <li key={s.id} className={`${row} flex items-start justify-between gap-3`}>
                <details className="min-w-0 text-sm">
                  <summary className="cursor-pointer">
                    {s.parentKey && (
                      <span className="text-zinc-500">
                        {s.parentKey.startsWith("new:") ? `${s.parentKey.slice(4)} (new)` : labelOfKey(s.parentKey)} ›{" "}
                      </span>
                    )}
                    <span className="font-semibold">{s.label ?? s.theme[0].toUpperCase() + s.theme.slice(1)}</span>{" "}
                    <span className="text-zinc-500">· {s.count} items</span>
                  </summary>
                  <p className="mt-1 text-xs text-zinc-500">
                    Now in {s.breakdown.map((b) => b.replace(":", " ")).join(", ").toLowerCase()}. e.g.{" "}
                    {s.examples.join(" · ")}
                  </p>
                </details>
                <div className="flex shrink-0 gap-2">
                  <form action={acceptSuggestion}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className={go}>Approve</button>
                  </form>
                  <form action={dismissSuggestion}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className={btn}>Dismiss</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager page={sp} total={suggestionCount} href={(n) => qs({ sp: n > 1 ? String(n) : undefined })} />
      </section>

      <section className="mb-10">
        <h2 className={`${h2} mb-2`}>Recategorizations from users ({userCount})</h2>
        <p className="mb-2 text-xs text-zinc-500">
          One line per suggestion, oldest first. Approve moves that one find (making the category first if it&apos;s
          new).
        </p>
        {userRows.length === 0 ? (
          <p className="text-sm text-zinc-500">None right now.</p>
        ) : (
          <ul className="rounded-lg border border-zinc-200 px-3 dark:border-zinc-800">
            {userRows.map((r) => (
              <li key={r.id} className={row}>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-sm">
                    <Link href={`/finds/${r.find.id}`} className="font-semibold hover:underline">
                      {r.find.title}
                    </Link>
                    <span className="block text-xs text-zinc-500">
                      {labelOfKey(r.find.category)} →{" "}
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {r.targetKey ? (
                          labelOfKey(r.targetKey)
                        ) : (
                          <>
                            {r.parentKey && `${labelOfKey(r.parentKey)} › `}“{r.name}” (new)
                          </>
                        )}
                      </span>{" "}
                      · by {r.user.username}
                    </span>
                  </p>
                  <div className="flex shrink-0 gap-2">
                    <form action={decideUserSuggestion}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="decision" value="accept" />
                      <button className={go}>Approve</button>
                    </form>
                    <form action={decideUserSuggestion}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="decision" value="dismiss" />
                      <button className={btn}>Dismiss</button>
                    </form>
                  </div>
                </div>
                {!r.targetKey && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-zinc-500">Change name or parent, or use an existing category</summary>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <form action={decideUserSuggestion} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="decision" value="accept" />
                        <input name="label" defaultValue={r.name ?? ""} className={`${input} w-36`} aria-label="Name" />
                        <CategorySelect name="parent" defaultValue={r.parentKey ?? ""} empty="Top level" ariaLabel="Parent" options={opts} favorites={favorites} className={`${input} w-40`} />
                        <button className={go}>Create and move</button>
                      </form>
                      <form action={decideUserSuggestion} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="decision" value="merge" />
                        <CategorySelect name="into" required placeholder="Move to existing…" ariaLabel="Move to existing" options={opts} favorites={favorites} className={`${input} w-40`} />
                        <button className={btn}>Move</button>
                      </form>
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pager page={up} total={userCount} href={(n) => qs({ up: n > 1 ? String(n) : undefined })} />
      </section>

      {/* ------------------------------------------------------------ needs attention */}
      <section className="mb-10">
        <h2 className={`${h2} mb-2`}>Needs attention</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
            <p className="mb-1 font-semibold">Empty categories ({empty.length})</p>
            {empty.length === 0 ? (
              <p className="text-xs text-zinc-500">None.</p>
            ) : (
              <ul className="text-xs">
                {empty.slice(0, ATTENTION).map((c) => (
                  <li key={c.key}>
                    <Link href={`/admin/categories/${c.key}`} className="hover:underline">
                      {pathLabel(all, c.key)}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {empty.length > ATTENTION && (
              <Link href="/admin/categories/attention?kind=empty" className="mt-1 block text-xs underline">
                See all
              </Link>
            )}
          </div>
          <div className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
            <p className="mb-1 font-semibold">Near-duplicates ({dupes.length})</p>
            {dupes.length === 0 ? (
              <p className="text-xs text-zinc-500">None.</p>
            ) : (
              <ul className="text-xs">
                {dupes.slice(0, ATTENTION).map((g) => (
                  <li key={g[0].key}>
                    {g.map((c, i) => (
                      <span key={c.key}>
                        {i > 0 && <span className="text-zinc-400"> · </span>}
                        <Link href={`/admin/categories/${c.key}`} className="hover:underline">
                          {pathLabel(all, c.key)}
                        </Link>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
            {dupes.length > ATTENTION && (
              <Link href="/admin/categories/attention?kind=duplicates" className="mt-1 block text-xs underline">
                See all
              </Link>
            )}
          </div>
          <div className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
            <p className="mb-1 font-semibold">Uncategorized</p>
            <p className="text-xs text-zinc-500">
              {feeder} {feeder === 1 ? "item" : "items"} in {labelOfKey(DEFAULT_CATEGORY)}.
            </p>
            {feeder > 0 && (
              <Link href={`/admin/categories/${DEFAULT_CATEGORY}`} className="mt-1 block text-xs underline">
                Sort them
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ tree */}
      <section className="mb-10">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className={h2}>All categories</h2>
          <form action="/admin/categories" className="flex items-center gap-1">
            <input name="q" defaultValue={q} placeholder="Find a category" aria-label="Find a category" className={`${input} w-48`} />
            <button className={btn}>Search</button>
            {q && (
              <Link href="/admin/categories" className="text-xs text-zinc-500 hover:underline">
                Clear
              </Link>
            )}
          </form>
        </div>
        {q ? (
          matches.length === 0 ? (
            <p className="text-sm text-zinc-500">No category matches “{q}”.</p>
          ) : (
            <ul className="rounded-lg border border-zinc-200 px-3 text-sm dark:border-zinc-800">
              {matches.map((c) => (
                <li key={c.key} className={`${row} flex justify-between gap-3`}>
                  <Link href={`/admin/categories/${c.key}`} className="hover:underline">
                    {pathLabel(all, c.key)}
                  </Link>
                  <span className="tabular-nums text-zinc-500">{counts.total(c.key)}</span>
                </li>
              ))}
            </ul>
          )
        ) : (
          <ul className="rounded-lg border border-zinc-200 px-3 text-sm dark:border-zinc-800">
            {top.map((c) => {
              const children = kids(c.key);
              const isOpen = openKey === c.key;
              return (
                <li key={c.key} className={row}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      {children.length > 0 ? (
                        <Link
                          href={qs({ open: isOpen ? undefined : c.key }) + `#cat-${c.key}`}
                          id={`cat-${c.key}`}
                          aria-expanded={isOpen}
                          className="w-4 text-zinc-400 hover:text-zinc-700"
                        >
                          {isOpen ? "▾" : "▸"}
                        </Link>
                      ) : (
                        <span className="w-4" />
                      )}
                      <Link href={`/admin/categories/${c.key}`} className="font-medium hover:underline">
                        {c.label}
                      </Link>
                      {children.length > 0 && <span className="text-xs text-zinc-400">{children.length} sub</span>}
                    </span>
                    <span className="tabular-nums text-zinc-500">{counts.total(c.key)}</span>
                  </div>
                  {isOpen && (
                    <ul className="mt-1 pl-6">
                      {children.flatMap((k) => [k, ...kids(k.key)]).map((k) => (
                        <li
                          key={k.key}
                          className="flex justify-between gap-3 py-0.5"
                          style={{ paddingLeft: k.parentKey === c.key ? 0 : "1.25rem" }}
                        >
                          <Link href={`/admin/categories/${k.key}`} className="hover:underline">
                            {k.label}
                          </Link>
                          <span className="tabular-nums text-zinc-500">{counts.total(k.key)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-zinc-500">New category</summary>
          <form action={createCategory} className="mt-2 flex flex-wrap items-center gap-2">
            <input name="label" placeholder="Name" required className={input} />
            <input name="slug" placeholder="slug (optional)" className={input} />
            <CategorySelect name="parentKey" empty="Top level" ariaLabel="Parent" options={opts} className={`${input} w-48`} />
            <button className={btn}>Create</button>
          </form>
        </details>
      </section>

      {/* ------------------------------------------------------------ log */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className={h2}>Recent changes</h2>
          <Link href="/admin/categories/log" className="text-xs underline">
            Full log
          </Link>
        </div>
        {logs.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing yet.</p>
        ) : (
          <ul className="text-xs">
            {logs.map((l) => (
              <li key={l.id} className="border-b border-zinc-100 py-1 dark:border-zinc-900">
                <span className="tabular-nums text-zinc-400">{l.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span>{" "}
                <span className="font-semibold">{l.actorName}</span> {l.action.toLowerCase().replace(/_/g, " ")}
                {l.categoryKey && <> · {labelOfKey(l.categoryKey)}</>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
