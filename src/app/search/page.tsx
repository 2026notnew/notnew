import type { Metadata } from "next";
import { FindCard } from "@/components/FindCard";
import { viewerIsStaff } from "@/lib/auth";
import { getRates, getViewer } from "@/lib/fx";
import { countryName, flagEmoji, shortCountryName } from "@/lib/country";
import { prisma } from "@/lib/prisma";
import { listable, searchFinds } from "@/lib/queries";
import { REGIONS, SORTS, hasFilters, parseSearch, toUsd, type SearchQuery } from "@/lib/search";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchQuery> }): Promise<Metadata> {
  const q = (await searchParams).q?.trim();
  return { title: q ? `“${q}” · Search · NotNew` : "Search · NotNew", robots: { index: false } };
}

const field =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchQuery> }) {
  const [p, staff, viewer, rates] = await Promise.all([searchParams, viewerIsStaff(), getViewer(), getRates()]);
  const f = parseSearch(p, viewer.country);
  const usdPer = rates[viewer.currency];
  const countries = await prisma.find.groupBy({
    by: ["country"],
    where: { ...listable(staff), country: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { country: "desc" } },
  });
  const results = hasFilters(f) ? await searchFinds(f, toUsd(f.min, usdPer), toUsd(f.max, usdPer), staff) : null;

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
        <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
          Search
        </button>
      </form>

      {results && (
        <>
          <p className="mb-4 text-sm text-zinc-500">
            {results.total === 0
              ? "Nothing matches. Try fewer words, a wider region or no price limit."
              : `${results.total.toLocaleString()} ${results.total === 1 ? "find" : "finds"}${results.total > results.finds.length ? `, showing the first ${results.finds.length}` : ""}.`}
            {(f.min !== null || f.max !== null) && ` Prices compared in ${viewer.currency} at today's rates.`}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.finds.map((find) => (
              <FindCard key={find.id} find={find} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}
