import Link from "next/link";
import { FindResults } from "@/components/FindResults";
import { ViewToggle } from "@/components/ViewToggle";
import { CATEGORY_PAGE_SIZE, CATEGORY_SORTS, findView, pageNumber, parseCategorySort, type CategorySort } from "@/lib/browse";
import { FavoriteStar } from "@/components/FavoriteStar";
import { MuteButton } from "@/components/MuteButton";
import { getAccount, muteFilter } from "@/lib/prefs";
import { viewerIsStaff } from "@/lib/auth";
import { getFindsInCategory, modelChips, styleChips } from "@/lib/queries";
import { STYLE_CONFIG, inStyleScope } from "@/lib/styles";
import { filterLabel } from "@/lib/filter-labels";
import { chipHref, knownChips, parseChips, toggleChip } from "@/lib/chips";
import { ancestorsOf, categoryButtons, categoryPath, descendantKeys, type CategoryRow } from "@/lib/categories";
import { favoriteState, getCategories } from "@/lib/categories-db";
import { followKey, parseSearch } from "@/lib/search";
import { followFilter, unfollowSearch } from "@/lib/follow-actions";
import { getViewer } from "@/lib/fx";
import { prisma } from "@/lib/prisma";
import { SignInButton } from "@clerk/nextjs";

/** One category page: the node, its children as filters, and everything under it. */
export async function CategoryView({
  node,
  model: wanted,
  style: wantedStyle,
  sort: wantedSort,
  page: wantedPage,
}: {
  node: CategoryRow;
  model?: string | null;
  style?: string | null;
  sort?: string | null;
  page?: string | null;
}) {
  const [all, fav, staff, account, hide, view] = await Promise.all([getCategories(), favoriteState(), viewerIsStaff(), getAccount(), muteFilter(node.key), findView()]);
  const muted = !!account?.muted.includes(node.key);
  const parent = node.parentKey ? all.find((c) => c.key === node.parentKey) : undefined;
  const trail = ancestorsOf(all, node.key);
  // Buttons are the node's own children; a leaf shows none and the breadcrumbs lead back up.
  const kids = categoryButtons(all, node.key);
  const keys = descendantKeys(all, node.key);
  const slugs = all.filter((c) => keys.includes(c.key)).map((c) => c.slug);
  // Models (Rolex: Submariner, GMT-Master) filter a maker's page; an unknown one is ignored.
  // Several can be on at once (?model=submariner,gmt-master): either model, and every other filter too.
  const wantedModels = parseChips(wanted);
  const wantedStyles = parseChips(wantedStyle);
  const styled = inStyleScope(node.key, (k) => all.find((c) => c.key === k)?.parentKey ?? null);
  const knownStyles = new Set(STYLE_CONFIG.styles.map((s) => s.slug));
  const style = wantedStyles.filter((s) => knownStyles.has(s));
  const models = await modelChips(node.key, keys, slugs, staff, 2, style);
  const model = knownChips(wantedModels, models.map((m) => m.slug));
  const rowLabel = (group: string) =>
    filterLabel(node.key, trail.map((c) => c.key), group);
  // Styles (Mid-Century, Art Deco, French Provincial) cut across the design families (config/styles.json).
  const styles = styled ? await styleChips(keys, staff, 2, model) : [];
  const sort = parseCategorySort(wantedSort);
  const page = pageNumber(wantedPage);
  const { finds, total } = await getFindsInCategory(keys, slugs, CATEGORY_PAGE_SIZE, staff, model, style, hide, sort, (page - 1) * CATEGORY_PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / CATEGORY_PAGE_SIZE));
  const here = categoryPath(all, node.key);
  // "Follow this filter": a chosen model or style on this page, saved as a followed search for the new-finds email.
  const filtered = model.length > 0 || style.length > 0;
  const followed =
    filtered && account
      ? await prisma.followedSearch.findUnique({
          where: { userId_query: { userId: account.user.id, query: followKey(parseSearch({ cat: node.slug, model: model.join(","), style: style.join(",") }, (await getViewer()).country)) } },
          select: { id: true },
        })
      : null;
  // Chips keep the sort and start again at page 1; the sort and pager keep the chips.
  const href = (o: { sort?: CategorySort; page?: number }) => chipHref(here, { model, style, sort: o.sort ?? sort, page: o.page });
  // "Aviation Posters" under Posters, "1980s Rock & Pop" for a decade under a genre; elsewhere the label.
  const label = /^\d{4}s$/.test(node.label) && parent
    ? `${node.label} ${parent.label}`
    : trail.some((c) => c.key === "POSTERS") ? `${node.label} Posters` : node.label;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-x-1.5 text-sm text-zinc-500">
          {[{ key: "", label: "All categories", href: "/categories" }, ...trail.map((c) => ({ key: c.key, label: c.label, href: categoryPath(all, c.key) }))].map((c, i) => (
            <span key={c.key || "all"} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden="true">›</span>}
              <Link href={c.href} className="rounded px-1 py-0.5 text-zinc-700 underline decoration-zinc-300 underline-offset-4 hover:bg-zinc-100 hover:text-zinc-950 hover:decoration-zinc-500 dark:text-zinc-300 dark:decoration-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-white">
                {c.label}
              </Link>
            </span>
          ))}
        </nav>
        <h1 className="flex items-center gap-2 text-3xl font-black tracking-tight">
          {label}
          <FavoriteStar categoryKey={node.key} label={label} isFavorite={fav.keys.includes(node.key)} signedIn={fav.signedIn} />
          <MuteButton categoryKey={node.key} label={label} muted={muted} signedIn={fav.signedIn} />
        </h1>
        {muted && (
          <p className="mt-1 text-xs text-zinc-500">
            Muted: hidden from Hot Finds and other category pages. Search still shows it.
          </p>
        )}
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{node.blurb || parent?.blurb}</p>
        {kids.length > 0 && (
          <nav className="mt-4 flex flex-wrap gap-2 text-sm">
            {[{ key: node.key, slug: "", label: `All ${node.label.toLowerCase()}` }, ...kids].map((c) => {
              const active = c.key === node.key;
              return (
                <Link
                  key={c.key}
                  href={categoryPath(all, c.key)}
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
        {styles.length > 0 && (
          <nav aria-label="Collections" className="mt-3 flex flex-wrap gap-2 text-xs">
            {[{ slug: "", label: "All collections", count: 0 }, ...styles].map((st) => {
              const active = st.slug ? style.includes(st.slug) : style.length === 0;
              return (
                <Link
                  key={st.slug || "all"}
                  href={chipHref(here, { model, style: st.slug ? toggleChip(style, st.slug) : [], sort })}
                  scroll={false}
                  className={`rounded-full border px-2.5 py-0.5 ${
                    active
                      ? "border-amber-700 bg-amber-700 text-white dark:border-amber-300 dark:bg-amber-300 dark:text-black"
                      : "border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950"
                  }`}
                >
                  {st.label}
                  {st.count > 0 && <span className="ml-1 opacity-60">{st.count}</span>}
                </Link>
              );
            })}
          </nav>
        )}
        {models.length > 0 &&
          // One row per filter group (Model, Subject, Maker...), in list order; chips without a group share one row. "All" sits on the first row.
          [...new Set(models.map((m) => m.filterGroup ?? ""))].map((group, row) => (
            <nav key={group || "models"} aria-label={group ? rowLabel(group) : "Models"} className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {group && <span className="w-20 text-zinc-500">{rowLabel(group)}</span>}
              {[...(row === 0 ? [{ slug: "", label: `All ${node.label}`, count: 0 }] : []), ...models.filter((m) => (m.filterGroup ?? "") === group)].map((m) => {
                const active = m.slug ? model.includes(m.slug) : model.length === 0;
                return (
                  <Link
                    key={m.slug || "all"}
                    href={chipHref(here, { model: m.slug ? toggleChip(model, m.slug) : [], style, sort })}
                    scroll={false}
                    className={`rounded-full border px-2.5 py-0.5 ${
                      active
                        ? "border-zinc-700 bg-zinc-700 text-white dark:border-zinc-300 dark:bg-zinc-300 dark:text-black"
                        : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    }`}
                  >
                    {m.label}
                    {m.count > 0 && <span className="ml-1 opacity-60">{m.count}</span>}
                  </Link>
                );
              })}
            </nav>
          ))}
      </header>

      {filtered && (
        <div className="mb-2 flex flex-wrap items-center justify-end gap-3 text-sm">
          {!account ? (
            <SignInButton mode="modal">
              <button className="text-zinc-500 underline-offset-2 hover:underline">Sign in to follow this filter</button>
            </SignInButton>
          ) : followed ? (
            <form action={unfollowSearch} className="flex items-center gap-2">
              <input type="hidden" name="id" value={followed.id} />
              <input type="hidden" name="back" value={chipHref(here, { model, style, sort })} />
              <span className="text-zinc-600 dark:text-zinc-400">Following this filter</span>
              <button className="text-zinc-500 underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white">Unfollow</button>
            </form>
          ) : (
            <form action={followFilter}>
              <input type="hidden" name="cat" value={node.slug} />
              <input type="hidden" name="model" value={model.join(",")} />
              <input type="hidden" name="style" value={style.join(",")} />
              <button
                className="rounded-md border border-zinc-300 px-3 py-1 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                title="Get new matches in your new-finds email"
              >
                Follow this filter
              </button>
            </form>
          )}
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-zinc-500">
          {total.toLocaleString()} {total === 1 ? "find" : "finds"}
          {pages > 1 && ` · page ${page} of ${pages}`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Sort" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-zinc-500">Sort:</span>
            {(Object.keys(CATEGORY_SORTS) as CategorySort[]).map((k) => (
              <Link
                key={k}
                href={href({ sort: k, page: 1 })}
                scroll={false}
                aria-current={k === sort ? "true" : undefined}
                className={k === sort ? "font-semibold text-zinc-900 dark:text-white" : "text-zinc-500 hover:text-zinc-900 hover:underline dark:hover:text-white"}
              >
                {CATEGORY_SORTS[k]}
              </Link>
            ))}
          </nav>
          <ViewToggle view={view} />
        </div>
      </div>

      {finds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 py-20 text-center text-zinc-500 dark:border-zinc-700">
          {page > 1 ? <Link href={href({ page: 1 })} className="underline">Back to page 1</Link> : <>No finds in {label} yet.</>}
        </div>
      ) : (
        <FindResults finds={finds} view={view} gridClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" saved={account?.saved} />
      )}

      {pages > 1 && finds.length > 0 && (
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-4 text-sm">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              ← Previous
            </Link>
          ) : (
            <span className="px-3 py-1 text-zinc-400">← Previous</span>
          )}
          <span className="text-zinc-500">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={href({ page: page + 1 })} className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              Next →
            </Link>
          ) : (
            <span className="px-3 py-1 text-zinc-400">Next →</span>
          )}
        </nav>
      )}
    </main>
  );
}
