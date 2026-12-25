import type { Metadata } from "next";
import { FindResults } from "@/components/FindResults";
import { ViewToggle } from "@/components/ViewToggle";
import { findView } from "@/lib/browse";
import { viewerIsStaff } from "@/lib/auth";
import { getRates, getViewer } from "@/lib/fx";
import { countryName, flagEmoji, shortCountryName } from "@/lib/country";
import { prisma } from "@/lib/prisma";
import { listable, searchCategoryCounts, searchFinds } from "@/lib/queries";
import { getCategories } from "@/lib/categories-db";
import { orderTree } from "@/lib/categories";
import { geocodeSearch } from "@/lib/geocode";
import { RADII, REGIONS, SORTS, categoryScope, fromKm, hasFilters, parseSearch, splitPicker, toKm, toUsd, type SearchQuery } from "@/lib/search";
import { getAccount } from "@/lib/prefs";
import { SITE_NAME } from "@/lib/site";
import { CONDITIONS, CONDITION_BADGES, CONDITION_LABELS, CONDITION_SLUGS } from "@/lib/condition";
import { SignInButton } from "@clerk/nextjs";
import { followKey } from "@/lib/search";
import { followSearch, unfollowSearch } from "@/lib/follow-actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchQuery> }): Promise<Metadata> {
  const q = (await searchParams).q?.trim();
  return { title: q ? `“${q}” · Search · ${SITE_NAME}` : `Search · ${SITE_NAME}`, robots: { index: false } };
}

const field =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchQuery & { follow?: string }> }) {
  const [p, staff, viewer, rates, account] = await Promise.all([searchParams, viewerIsStaff(), getViewer(), getRates(), getAccount()]);
  const pref = account?.pref;
  const f = parseSearch(p, viewer.country, { unit: pref?.units === "mi" || pref?.units === "km" ? pref.units : null, within: pref?.radius });
  // A saved home place fills in "near" until the form is sent; it never filters on its own.
  const nearStart = p.near === undefined ? (pref?.homePlace ?? "") : p.near.trim().slice(0, 100);
  const usdPer = rates[viewer.currency];
  const countries = await prisma.find.groupBy({
    by: ["country"],
    where: { ...listable(staff), country: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { country: "desc" } },
  });
  const all = await getCategories();
  const tree = orderTree(all);
  const depth = (key: string | null, d = 0): number => (key ? depth(all.find((c) => c.key === key)?.parentKey ?? null, d + 1) : d - 1);
  const scope = categoryScope(all, f.cats);
  const picked = new Set(scope?.picked ?? []);
  // A single-country region narrows where the typed place is looked up.
  const hint = f.countries?.length === 1 ? f.countries[0] : viewer.country;
  const origin = f.near ? await geocodeSearch(f.near, hint).catch(() => undefined) : null;
  const nearFailed = !!f.near && !origin;
  const pinned = origin ? await prisma.find.count({ where: { ...listable(staff), lat: { not: null } } }) : 0;
  const results =
    hasFilters(f) && !nearFailed
      ? await searchFinds(f, scope, origin ? { lat: origin.lat, lng: origin.lng, km: toKm(f.within, f.unit) } : null, toUsd(f.min, usdPer), toUsd(f.max, usdPer), staff)
      : null;
  // Categories with results for these words come first; with none picked they start ticked, so unticking one drops it.
  const origin2 = origin ? { lat: origin.lat, lng: origin.lng, km: toKm(f.within, f.unit) } : null;
  const counts = results && !nearFailed ? await searchCategoryCounts(f, origin2, toUsd(f.min, usdPer), toUsd(f.max, usdPer), staff) : null;
  const picker = counts && counts.size ? splitPicker(tree, counts) : null;
  const rows = picker ? picker.rest : tree.map((c) => ({ ...c, depth: depth(c.key) }));
  // This page's own query string, less sort and the follow notice, for the Follow button.
  const qs = new URLSearchParams(
    Object.entries(p).flatMap(([k, v]) => (k === "sort" || k === "follow" || v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]))),
  ).toString();
  const followed = results && account ? await prisma.followedSearch.findUnique({ where: { userId_query: { userId: account.user.id, query: followKey(f) } }, select: { id: true } }) : null;
  const away = (id: string) => {
    const k = results?.km.get(id);
    if (k === undefined) return null;
    const d = fromKm(k, f.unit);
    return `${d < 1 ? "<1" : d < 10 ? d.toFixed(1).replace(/\.0$/, "") : Math.round(d)} ${f.unit} away`;
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-4 text-2xl font-black tracking-tight">Search</h1>

      <form action="/search" method="get" className="mb-8 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto_auto]">
        <input
          type="search"
          name="q"
          defaultValue={f.q}
          placeholder='Keywords, e.g. gibson les paul or "art deco" lamp'
          aria-label="Keywords"
          className={field}
          autoFocus={!f.q}
        />
        <select name="region" defaultValue={f.region} aria-label="Where" className={field}>
          <option value="">Anywhere</option>
          <option value="near">
            In {shortCountryName(viewer.country)} {flagEmoji(viewer.country)}
          </option>
          <optgroup label="Regions">
            {Object.entries(REGIONS).map(([k, r]) => (
              <option key={k} value={k}>
                {r.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Countries">
            {countries.map((c) => (
              <option key={c.country} value={c.country!}>
                {flagEmoji(c.country!)} {countryName(c.country!)} ({c._count._all})
              </option>
            ))}
          </optgroup>
        </select>
        <div className="flex items-center gap-1">
          <input name="min" inputMode="decimal" defaultValue={f.min ?? ""} placeholder="Min" aria-label={`Minimum price in ${viewer.currency}`} className={`${field} w-24`} />
          <span className="text-zinc-400">–</span>
          <input name="max" inputMode="decimal" defaultValue={f.max ?? ""} placeholder="Max" aria-label={`Maximum price in ${viewer.currency}`} className={`${field} w-24`} />
          <span className="text-xs text-zinc-500">{viewer.currency}</span>
        </div>
        <select name="sort" defaultValue={f.sort} aria-label="Sort" className={field}>
          {Object.entries(SORTS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-5">
          <span className="text-sm text-zinc-600 dark:text-zinc-400">Distance</span>
          <select name="within" defaultValue={f.within ? String(f.within) : "any"} aria-label="Distance" className={field}>
            <option value="any">Any distance</option>
            {RADII.map((r) => (
              <option key={r} value={r}>
                {r} {f.unit}
              </option>
            ))}
          </select>
          <span className="text-sm text-zinc-600 dark:text-zinc-400">of</span>
          <input
            name="near"
            defaultValue={nearStart}
            placeholder={viewer.country === "GB" ? "Town or postcode, e.g. Leeds or SK11 6AA" : viewer.country === "US" ? "Town or ZIP, e.g. Oakland or 94110" : "Town or post code"}
            aria-label="Near a town or post code"
            className={`${field} min-w-56 flex-1`}
          />
        </div>
        <details className="relative sm:col-span-5" open={!!picker || (picked.size > 0 && !results)}>
          <summary className="cursor-pointer select-none text-sm font-medium text-zinc-600 dark:text-zinc-400">
            Categories{picked.size ? `: ${all.filter((c) => picked.has(c.slug)).map((c) => c.label).join(", ")}` : " (all)"}{picker && !picked.size ? ` · results in ${picker.withResults.filter((c) => c.depth === 0).length}` : ""}
          </summary>
          <fieldset className="mt-2 grid max-h-80 grid-cols-1 gap-x-6 gap-y-1 overflow-y-auto rounded-md border border-zinc-200 p-3 text-sm sm:grid-cols-3 dark:border-zinc-800">
            <legend className="sr-only">Categories</legend>
            {picker && (
              <div className="col-span-full mb-2 border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">With results for this search</p>
                <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-3">
                  {picker.withResults.map((c) => (
                    <label key={c.key} className={`flex items-center gap-2 ${c.depth === 0 ? "font-semibold" : "text-zinc-600 dark:text-zinc-400"}`} style={{ paddingLeft: `${c.depth}rem` }}>
                      <input type="checkbox" name="cat" value={c.slug} defaultChecked={picked.size ? picked.has(c.slug) : c.depth === 0} />
                      {c.label} <span className="text-xs font-normal text-zinc-500">{c.count}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {picker && picker.rest.length > 0 && <p className="col-span-full text-xs font-semibold uppercase tracking-wide text-zinc-500">All other categories</p>}
            {rows.map((c) => (
              <label key={c.key} className={`flex items-center gap-2 ${c.depth === 0 ? "font-semibold" : "text-zinc-600 dark:text-zinc-400"}`} style={{ paddingLeft: `${c.depth}rem` }}>
                <input type="checkbox" name="cat" value={c.slug} defaultChecked={picked.has(c.slug)} />
                {c.label}
              </label>
            ))}
          </fieldset>
          <p className="mt-1 text-xs text-zinc-500">Pick as many as you like. A top category includes everything under it.</p>
        </details>
        <details className="relative sm:col-span-5" open={!!f.conditions && !results}>
          <summary className="cursor-pointer select-none text-sm font-medium text-zinc-600 dark:text-zinc-400">
            Condition{f.conditions ? `: ${f.conditions.map((c) => CONDITION_BADGES[c] || CONDITION_LABELS[c]).join(", ")}` : " (all)"}
          </summary>
          <fieldset className="mt-2 flex flex-wrap gap-x-6 gap-y-1 rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-800">
            <legend className="sr-only">Condition</legend>
            {CONDITIONS.map((c) => (
              <label key={c} className="flex items-center gap-2">
                <input type="checkbox" name="cond" value={CONDITION_SLUGS[c]} defaultChecked={!f.conditions || f.conditions.includes(c)} />
                {CONDITION_LABELS[c]}
              </label>
            ))}
          </fieldset>
          <p className="mt-1 text-xs text-zinc-500">Untick what you don&apos;t want. Most imported finds don&apos;t say, so Unknown stays ticked unless you untick it.</p>
        </details>
        <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
          Search
        </button>
      </form>

      {nearFailed && (
        <p className="mb-4 text-sm text-red-600">
          {origin === undefined ? "The place lookup didn't answer just now; try again in a moment." : `Couldn't find “${f.near}” on the map. Try a town name or a full post code.`}
        </p>
      )}
      {origin && (
        <p className="mb-2 text-sm text-zinc-500">
          Within {f.within} {f.unit} of {origin.label.split(", ").slice(0, 3).join(", ")}. Only finds whose seller&apos;s town is known can be measured
          ({pinned.toLocaleString()} so far).
        </p>
      )}
      {results && (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-end gap-3 text-sm">
            {p.follow === "on" && followed && (
              <span className="text-emerald-700 dark:text-emerald-400">
                Following. New matches come in your new-finds email
                {pref?.alertFrequency === "OFF" || !pref ? (
                  <>
                    {" "}(turn it on in <a href="/account#email" className="underline">Account</a>)
                  </>
                ) : null}
                .
              </span>
            )}
            {p.follow === "full" && <span className="text-red-600">You follow 25 searches already; unfollow one in Account first.</span>}
            {!account ? (
              <SignInButton mode="modal">
                <button className="text-zinc-500 underline-offset-2 hover:underline">Sign in to follow this search</button>
              </SignInButton>
            ) : followed ? (
              <form action={unfollowSearch} className="flex items-center gap-2">
                <input type="hidden" name="id" value={followed.id} />
                <input type="hidden" name="back" value={`/search?${qs}`} />
                <span className="text-zinc-600 dark:text-zinc-400">Following this search</span>
                <button className="text-zinc-500 underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white">Unfollow</button>
              </form>
            ) : (
              <form action={followSearch}>
                <input type="hidden" name="qs" value={qs} />
                <button className="rounded-md border border-zinc-300 px-3 py-1 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900" title="Get new matches in your new-finds email">
                  Follow this search
                </button>
              </form>
            )}
          </div>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <p className="text-sm text-zinc-500">
            {results.total === 0
              ? "Nothing matches. Try fewer words, a wider region or no price limit."
              : `${results.total.toLocaleString()} ${results.total === 1 ? "find" : "finds"}${results.total > results.finds.length ? `, showing the first ${results.finds.length}` : ""}.`}
            {(f.min !== null || f.max !== null) && ` Prices compared in ${viewer.currency} at today's rates.`}
          </p>
            <ViewToggle view={await findView()} />
          </div>
          <FindResults finds={results.finds} view={await findView()} gridClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" saved={account?.saved} away={away} />
        </>
      )}
    </main>
  );
}
