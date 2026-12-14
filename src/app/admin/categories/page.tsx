import { loadThemes } from "@/lib/themes-db";
import Link from "next/link";
import type { Metadata } from "next";
import { CategoryOptions } from "@/components/CategoryOptions";
import { PendingButton } from "@/components/PendingButton";
import { groupSuggestions, USER_SUGGEST } from "@/lib/user-suggestions";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, descendantKeys, pathLabel } from "@/lib/categories";
import { favoriteCategoryKeys, getCategories } from "@/lib/categories-db";
import { SUGGEST } from "@/lib/children";
import { DRAFT, draftCounts } from "@/lib/category-draft";
import {
  acceptSuggestion,
  applyDraft,
  checkForNewCategories,
  createCategory,
  decideUserSuggestions,
  dismissSuggestion,
  mergeCategory,
  moveItems,
  nestCategory,
  renameCategory,
} from "@/lib/category-actions";
import { ConfirmButton } from "@/components/ConfirmButton";

export const metadata: Metadata = { title: "Categories — Moderation — NotNew" };

const ITEMS_SHOWN = 150;
const input =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";
const btn =
  "rounded-md border border-zinc-300 px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const h2 = "mb-3 text-sm font-bold uppercase tracking-wider text-zinc-500";

export default async function CategoriesAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ cat?: string; checked?: string }>;
}) {
  const staff = await requireStaff();
  const { cat, checked } = await searchParams;
  const all = await getCategories();
  const depth = (key: string | null): number => {
    let d = 0;
    for (let k = key; k; k = all.find((c) => c.key === k)?.parentKey ?? null) d++;
    return d;
  };

  const [findCounts, queueCounts, suggestions, logs, feederFinds, feederQueue, userRows] = await Promise.all([
    prisma.find.groupBy({ by: ["category"], where: { status: { not: "REJECTED" } }, _count: true }),
    prisma.queueItem.groupBy({ by: ["category"], where: { status: { in: ["POOL", "QUEUED"] } }, _count: true }),
    prisma.categorySuggestion.findMany({
      where: { status: "OPEN", count: { gt: 0 } },
      orderBy: [{ parentKey: { sort: "asc", nulls: "first" } }, { count: "desc" }],
    }),
    prisma.categoryLog.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.find.findMany({
      where: { category: DEFAULT_CATEGORY, status: { not: "REJECTED" } },
      select: { title: true, url: true, theme: true },
    }),
    prisma.queueItem.findMany({
      where: { category: DEFAULT_CATEGORY, status: { in: ["POOL", "QUEUED"] } },
      select: { title: true, url: true, theme: true },
    }),
    prisma.userCategorySuggestion.findMany({
      where: { status: "OPEN" },
      include: { find: { select: { title: true, category: true } }, user: { select: { username: true } } },
    }),
  ]);
  const userGroups = groupSuggestions(
    userRows.map((r) => ({
      id: r.id,
      groupKey: r.groupKey,
      targetKey: r.targetKey,
      name: r.name,
      parentKey: r.parentKey,
      findId: r.findId,
      findTitle: r.find.title,
      findCategory: r.find.category,
      username: r.user.username,
      createdAt: r.createdAt,
    })),
  );
  const labelOfKey = (k: string | null) => (k ? (all.some((c) => c.key === k) ? pathLabel(all, k) : k) : "");
  const own = new Map<string, number>();
  for (const r of [...findCounts, ...queueCounts]) own.set(r.category, (own.get(r.category) ?? 0) + r._count);
  const total = (key: string) => descendantKeys(all, key).reduce((s, k) => s + (own.get(k) ?? 0), 0);
  await loadThemes(prisma);
  const draft = draftCounts([...feederFinds, ...feederQueue]);
  const draftDepth = (k?: string): number =>
    k ? 1 + draftDepth(DRAFT.nodes.find((n) => n.key === k)?.parentKey) : 0;

  // Items of one category, for moving.
  const picked = cat ? all.find((c) => c.key === cat) : undefined;
  const [pickFinds, pickQueue] = picked
    ? await Promise.all([
        prisma.find.findMany({
          where: { category: picked.key, status: { not: "REJECTED" } },
          orderBy: { createdAt: "desc" },
          take: ITEMS_SHOWN,
          select: { id: true, title: true, status: true },
        }),
        prisma.queueItem.findMany({
          where: { category: picked.key, status: { in: ["POOL", "QUEUED"] } },
          orderBy: { queuedAt: "desc" },
          take: ITEMS_SHOWN,
          select: { id: true, title: true, status: true },
        }),
      ])
    : [[], []];

  const favorites = await favoriteCategoryKeys();
  const options = (
    <CategoryOptions options={all.map((c) => ({ key: c.key, label: pathLabel(all, c.key) }))} favorites={favorites} />
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
          ← Moderation
        </Link>
        <h1 className="text-3xl font-black tracking-tight">Categories</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Signed in as {staff.username}. Every change here is logged below.
        </p>
      </header>

      {/* ---------------------------------------------------------- suggestions */}
      <section className="mb-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className={`${h2} mb-0`}>Suggested categories ({suggestions.length})</h2>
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
        <p className="mb-3 text-xs text-zinc-500">
          Counted nightly. Kinds of thing with {SUGGEST.threshold}+ items get an eBay-style name and parent
          (Jewelry › Rings; a new parent is made on accept) and take the items now in{" "}
          {SUGGEST.moveFrom.join(", ").toLowerCase()}. Makers found inside a category (Watches › Cartier) take that
          category&apos;s items that name them.
        </p>
        {suggestions.length === 0 ? (
          <p className="text-sm text-zinc-500">None right now.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {suggestions.map((s) => (
              <li
                key={s.id}
                className="flex items-start justify-between gap-4 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">
                    {s.parentKey && (
                      <span className="font-normal text-zinc-500">
                        {s.parentKey.startsWith("new:") ? `${s.parentKey.slice(4)} (new)` : labelOfKey(s.parentKey)} ›{" "}
                      </span>
                    )}
                    {s.label ?? s.theme[0].toUpperCase() + s.theme.slice(1)}{" "}
                    <span className="font-normal text-zinc-500">
                      · {s.count} items ({s.breakdown.map((b) => b.replace(":", " ")).join(", ").toLowerCase()})
                    </span>
                  </p>
                  <p className="mt-1 truncate text-xs text-zinc-500">e.g. {s.examples.join(" · ")}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <form action={acceptSuggestion}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500">
                      Accept
                    </button>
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
      </section>

      {/* ---------------------------------------------------------- user suggestions */}
      <section className="mb-10">
        <h2 className={h2}>Suggestions from users ({userRows.length})</h2>
        <p className="mb-3 text-xs text-zinc-500">
          Signed-in users suggest a category from a find page, up to {USER_SUGGEST.perDay} a day each. Grouped by
          what they suggested. Accept moves the finds (creating the category if it&apos;s new); merge sends a new
          name&apos;s finds to an existing category instead.
        </p>
        {userGroups.length === 0 ? (
          <p className="text-sm text-zinc-500">None right now.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {userGroups.map((g) => (
              <li key={g.groupKey} className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                <p className="font-semibold">
                  {g.targetKey ? (
                    <>Move to {labelOfKey(g.targetKey)}</>
                  ) : (
                    <>
                      New: “{g.name}”
                      {g.parentKey && <span className="font-normal text-zinc-500"> under {labelOfKey(g.parentKey)}</span>}
                    </>
                  )}{" "}
                  <span className="font-normal text-zinc-500">
                    · {g.count} {g.count === 1 ? "suggestion" : "suggestions"} by {g.users.join(", ")}
                  </span>
                </p>
                <ul className="mt-1 text-xs text-zinc-500">
                  {g.finds.map((f) => (
                    <li key={f.id}>
                      <Link href={`/finds/${f.id}`} className="hover:underline">
                        {f.title}
                      </Link>{" "}
                      (now in {labelOfKey(f.category)})
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {g.targetKey ? (
                    <form action={decideUserSuggestions}>
                      <input type="hidden" name="group" value={g.groupKey} />
                      <input type="hidden" name="decision" value="accept" />
                      <button className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500">
                        Accept: move {g.finds.length}
                      </button>
                    </form>
                  ) : (
                    <>
                      <form action={decideUserSuggestions} className="flex items-center gap-1">
                        <input type="hidden" name="group" value={g.groupKey} />
                        <input type="hidden" name="decision" value="accept" />
                        <input name="label" defaultValue={g.name ?? ""} className={`${input} w-36`} aria-label="Name" />
                        <select name="parent" defaultValue={g.parentKey ?? ""} className={`${input} w-40`} aria-label="Parent">
                          <option value="">Top level</option>
                          {options}
                        </select>
                        <button className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500">
                          Create and move {g.finds.length}
                        </button>
                      </form>
                      <form action={decideUserSuggestions} className="flex items-center gap-1">
                        <input type="hidden" name="group" value={g.groupKey} />
                        <input type="hidden" name="decision" value="merge" />
                        <select name="into" required defaultValue="" className={`${input} w-40`} aria-label="Merge into">
                          <option value="" disabled>
                            Merge into…
                          </option>
                          {options}
                        </select>
                        <button className={btn}>Merge</button>
                      </form>
                    </>
                  )}
                  <form action={decideUserSuggestions}>
                    <input type="hidden" name="group" value={g.groupKey} />
                    <input type="hidden" name="decision" value="dismiss" />
                    <button className={btn}>Dismiss</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------------------------------------------------- tree */}
      <section className="mb-10">
        <h2 className={h2}>Tree</h2>
        <form action={createCategory} className="mb-4 flex flex-wrap items-center gap-2">
          <input name="label" placeholder="New category" required className={input} />
          <input name="slug" placeholder="slug (optional)" className={input} />
          <select name="parentKey" defaultValue="" className={input}>
            <option value="">Top level</option>
            {options}
          </select>
          <button className={btn}>Create</button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="py-1 pr-3">Category</th>
                <th className="py-1 pr-3 text-right">Items</th>
                <th className="py-1 pr-3">Rename</th>
                <th className="py-1 pr-3">Nest under</th>
                <th className="py-1">Merge into</th>
              </tr>
            </thead>
            <tbody>
              {all.map((c) => (
                <tr key={c.key} className="border-t border-zinc-100 align-top dark:border-zinc-900">
                  <td className="py-2 pr-3" style={{ paddingLeft: `${(depth(c.parentKey) * 1.25).toFixed(2)}rem` }}>
                    <Link href={`/admin/categories?cat=${c.key}#items`} className="font-medium hover:underline">
                      {c.label}
                    </Link>
                    <span className="ml-1 text-xs text-zinc-400">/{c.slug}</span>
                    {c.theme && <span className="ml-1 text-xs text-zinc-400">· theme {c.theme}</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {total(c.key)}
                    {total(c.key) !== (own.get(c.key) ?? 0) && (
                      <span className="text-xs text-zinc-400"> ({own.get(c.key) ?? 0} direct)</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <form action={renameCategory} className="flex gap-1">
                      <input type="hidden" name="key" value={c.key} />
                      <input type="hidden" name="blurb" value={c.blurb} />
                      <input name="label" defaultValue={c.label} className={`${input} w-32`} />
                      <input name="slug" defaultValue={c.slug} className={`${input} w-28`} />
                      <button className={btn}>Save</button>
                    </form>
                  </td>
                  <td className="py-2 pr-3">
                    <form action={nestCategory} className="flex gap-1">
                      <input type="hidden" name="key" value={c.key} />
                      <select name="parentKey" defaultValue={c.parentKey ?? ""} className={`${input} w-40`}>
                        <option value="">Top level</option>
                        {all
                          .filter((p) => !descendantKeys(all, c.key).includes(p.key))
                          .map((p) => (
                            <option key={p.key} value={p.key}>
                              {pathLabel(all, p.key)}
                            </option>
                          ))}
                      </select>
                      <button className={btn}>Move</button>
                    </form>
                  </td>
                  <td className="py-2">
                    {c.key !== DEFAULT_CATEGORY && (
                      <form action={mergeCategory} className="flex gap-1">
                        <input type="hidden" name="key" value={c.key} />
                        <select name="into" defaultValue="" required className={`${input} w-40`}>
                          <option value="" disabled>
                            Pick…
                          </option>
                          {all
                            .filter((p) => !descendantKeys(all, c.key).includes(p.key))
                            .map((p) => (
                              <option key={p.key} value={p.key}>
                                {pathLabel(all, p.key)}
                              </option>
                            ))}
                        </select>
                        <ConfirmButton
                          message={`Merge ${c.label} into the chosen category? Its items, saved searches and sub-categories move there and ${c.label} is removed.`}
                          className={btn}
                        >
                          Merge
                        </ConfirmButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------------------------------------------------------- move items */}
      <section id="items" className="mb-10">
        <h2 className={h2}>Move items</h2>
        <form className="mb-3 flex items-center gap-2" action="/admin/categories#items">
          <select name="cat" defaultValue={picked?.key ?? ""} className={input}>
            <option value="" disabled>
              Show items in…
            </option>
            {options}
          </select>
          <button className={btn}>Show</button>
        </form>
        {picked && (
          <form action={moveItems}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span>
                {pickFinds.length + pickQueue.length} in {pathLabel(all, picked.key)}
                {pickFinds.length + pickQueue.length >= ITEMS_SHOWN && ` (first ${ITEMS_SHOWN} of each kind)`}. Move
                ticked to
              </span>
              <select name="to" required defaultValue="" className={input}>
                <option value="" disabled>
                  Pick…
                </option>
                {options}
              </select>
              <button className={btn}>Move</button>
            </div>
            <ul className="max-h-[32rem] overflow-y-auto rounded-md border border-zinc-200 text-sm dark:border-zinc-800">
              {[
                ...pickFinds.map((f) => ({ v: `f:${f.id}`, title: f.title, tag: `find · ${f.status.toLowerCase()}` })),
                ...pickQueue.map((q) => ({ v: `q:${q.id}`, title: q.title, tag: "queue" })),
              ].map((it) => (
                <li key={it.v} className="border-b border-zinc-100 px-3 py-1.5 last:border-0 dark:border-zinc-900">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="item" value={it.v} />
                    <span className="min-w-0 flex-1 truncate">{it.title}</span>
                    <span className="text-xs text-zinc-400">{it.tag}</span>
                  </label>
                </li>
              ))}
            </ul>
          </form>
        )}
      </section>

      {/* ---------------------------------------------------------- draft */}
      <section className="mb-10">
        <h2 className={h2}>Starting tree draft (not applied)</h2>
        <p className="mb-3 text-xs text-zinc-500">
          From config/category-draft.json: where each of the {feederFinds.length + feederQueue.length} items in
          Curiosities would go, by title keywords, importer theme, then shop. Apply creates the new categories,
          nests the existing ones as shown, and moves these items. Admins only.
        </p>
        <ul className="mb-3 text-sm">
          {draft.counts.map((c) => (
            <li key={c.node.key} style={{ paddingLeft: `${draftDepth(c.node.parentKey) * 1.25}rem` }} className="py-0.5">
              <span className="font-medium">{c.node.label}</span>
              {c.node.existing && <span className="text-xs text-zinc-400"> (exists)</span>}{" "}
              <span className="tabular-nums text-zinc-500">{c.total}</span>
              {c.examples.length > 0 && (
                <span className="ml-2 text-xs text-zinc-400">e.g. {c.examples.slice(0, 3).join(" · ")}</span>
              )}
            </li>
          ))}
          <li className="py-0.5 text-zinc-500">Stays in Curiosities: {draft.unplaced.length}</li>
        </ul>
        {staff.role === "ADMIN" && (
          <form action={applyDraft}>
            <ConfirmButton
              message="Apply the starting tree? This creates the new categories, nests existing ones as drafted, and moves the Curiosities items listed above."
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black"
            >
              Apply draft
            </ConfirmButton>
          </form>
        )}
      </section>

      {/* ---------------------------------------------------------- log */}
      <section>
        <h2 className={h2}>Log</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing yet.</p>
        ) : (
          <ul className="text-xs">
            {logs.map((l) => (
              <li key={l.id} className="border-b border-zinc-100 py-1 dark:border-zinc-900">
                <span className="tabular-nums text-zinc-400">{l.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span>{" "}
                <span className="font-semibold">{l.actorName}</span> {l.action.toLowerCase().replace(/_/g, " ")}
                {l.categoryKey && <> · {l.categoryKey}</>}{" "}
                <span className="text-zinc-500">{JSON.stringify(l.detail).slice(0, 200)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
