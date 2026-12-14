import Link from "next/link";
import type { Metadata } from "next";
import { CategoryOptions } from "@/components/CategoryOptions";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import {
  createSavedSearch,
  updateSavedSearch,
  toggleSavedSearch,
  deleteSavedSearch,
  runIngestionNow,
} from "@/lib/actions";
import { addStarterSearches } from "@/lib/queue-actions";
import { ABROAD_SOURCES, QUEUE } from "@/lib/sourcing/config";
import { FEED_SITES } from "@/lib/sourcing/feeds";
import { STARTER_SEARCHES } from "@/lib/sourcing/starter-searches";
import { SEARCH_SOURCES, SOURCE_LABELS } from "@/lib/categories";
import { categoryOptions, favoriteCategoryKeys } from "@/lib/categories-db";
import { ConfirmButton } from "@/components/ConfirmButton";
import { adapterFor } from "@/lib/sourcing/run";

export const metadata: Metadata = { title: "Sources — NotNew" };

const inputClass =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export default async function AdminSourcesPage() {
  await requireAdmin();
  const categories = await categoryOptions();
  const favorites = await favoriteCategoryKeys();

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [searches, queuedToday, history, health] = await Promise.all([
    prisma.savedSearch.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.queueItem.count({ where: { queuedAt: { gte: startOfToday } } }),
    prisma.queueItem.groupBy({
      by: ["searchId", "status"],
      where: { status: { in: ["APPROVED", "SKIPPED"] }, searchId: { not: null } },
      _count: { _all: true },
    }),
    prisma.sourceHealth.findMany(),
  ]);
  const tally = (id: string, status: "APPROVED" | "SKIPPED") =>
    history.find((h) => h.searchId === id && h.status === status)?._count._all ?? 0;
  const usShare = Math.round(QUEUE.usShare * 100);

  // What each source needs before its searches run. Key names only: the
  // values live in .env.local on the server and never show here.
  const NEEDS: Partial<Record<(typeof SEARCH_SOURCES)[number], string[]>> = {
    EBAY: ["EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET"],
    ETSY: ["ETSY_API_KEY"],
    REVERB: ["REVERB_API_TOKEN"],
    GSA_AUCTIONS: ["GSA_API_KEY"],
  };
  const blockedNow = health.filter((h) => h.blocked);
  const when = (d: Date) =>
    d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const status = SEARCH_SOURCES.map((source) => ({
    source,
    ready: adapterFor(source)?.isConfigured() ?? false,
    blocked: blockedNow.some((h) => h.source === source),
    needs: NEEDS[source] ?? [],
  }));
  const missing = status.filter((s) => !s.ready && s.needs.length);
  const sites = FEED_SITES.filter((f) => f.enabled !== false);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-8">
        <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
          ← Moderation
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight">
          Automated Sources
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          {queuedToday} of {QUEUE.dailySize} queued today, {usShare}% US and{" "}
          {100 - usShare}% abroad. They wait in the{" "}
          <Link href="/admin/queue" className="underline">
            daily queue
          </Link>{" "}
          for you to approve or skip. Only things that look old or collectible get
          in: nothing listed as new, nothing under the minimum price, and no
          reproductions.
        </p>
      </header>

      <div className="mb-6 flex flex-wrap gap-2 text-xs">
        {status.map((st) => (
          <span
            key={st.source}
            className={`rounded px-2 py-1 font-semibold ${st.blocked ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" : st.ready ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}
          >
            {SOURCE_LABELS[st.source]}
            {st.blocked ? ": blocked" : st.ready ? " connected" : " not configured"}
          </span>
        ))}
      </div>

      {blockedNow.length > 0 && (
        <div className="mb-6 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {blockedNow.map((h) => (
            <p key={h.source}>
              {SOURCE_LABELS[h.source]} has been blocking this server since{" "}
              {when(h.since)} (last try {when(h.checkedAt)}
              {h.note ? `, ${h.note}` : ""}). Its searches and checks keep
              running at their usual pace and count a block as no answer, so
              nothing is marked Too Late because of it. The badge clears on
              the first real answer.
            </p>
          ))}
        </div>
      )}

      {missing.length > 0 && (
        <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          To enable a source, add its credentials to <code>.env.local</code>:{" "}
          {missing.map((m, i) => (
            <span key={m.source}>
              {i > 0 && "; "}
              {SOURCE_LABELS[m.source]} needs{" "}
              {m.needs.map((n, j) => (
                <span key={n}>
                  {j > 0 && " + "}
                  <code>{n}</code>
                </span>
              ))}
            </span>
          ))}
          . Searches for unconfigured sources sit idle.
        </div>
      )}

      {sites.length > 0 && (
        <p className="mb-6 text-xs text-zinc-500">
          Forums &amp; niche sites read their public feeds, obey each site&apos;s
          robots.txt and wait between requests:{" "}
          {sites.map((f, i) => (
            <span key={f.key}>
              {i > 0 && ", "}
              {f.name} ({[...new Set(f.feeds.map((x) => categories.find((c) => c.key === x.category)?.label ?? x.category))].join(", ")})
            </span>
          ))}
          . A search there takes the newest posts in its category whose title
          or text matches the query: <code>*</code> for all, or{" "}
          <code>lathe|anvil</code> for either. Add a site in{" "}
          <code>src/lib/sourcing/feeds.ts</code>.
        </p>
      )}

      <section className="mb-10 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-500">
          Add a saved search
        </h2>
        <form action={createSavedSearch} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Source
            <select name="source" defaultValue="EBAY" className={inputClass}>
              {SEARCH_SOURCES.map((v) => (
                <option key={v} value={v}>
                  {SOURCE_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Category
            <select name="category" defaultValue="" className={inputClass} required>
              <option value="" disabled>
                Choose…
              </option>
              <CategoryOptions options={categories} favorites={favorites} />
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
            Query
            <input
              name="query"
              required
              placeholder="vintage concert poster fillmore"
              className={`${inputClass} w-full`}
            />
          </label>
          <label className="flex w-28 flex-col gap-1 text-xs font-medium">
            CL site
            <input
              name="region"
              placeholder="sfbay"
              className={inputClass}
            />
          </label>
          <label className="flex w-24 flex-col gap-1 text-xs font-medium">
            Min $
            <input
              name="minPrice"
              type="number"
              min={100}
              defaultValue={100}
              className={inputClass}
            />
          </label>
          <label className="flex basis-full flex-col gap-1 text-xs font-medium sm:basis-[calc(50%-0.375rem)]">
            Rule out words
            <input
              name="excludeWords"
              placeholder="aftermarket, redial"
              className={`${inputClass} w-full`}
            />
          </label>
          <label className="flex basis-full flex-col gap-1 text-xs font-medium sm:basis-[calc(50%-0.375rem)]">
            Rank higher words
            <input
              name="boostWords"
              placeholder="first printing, signed"
              className={`${inputClass} w-full`}
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-medium">
            <input type="checkbox" name="international" defaultChecked />
            Also search abroad
          </label>
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black">
            Add
          </button>
        </form>
        <p className="mt-2 text-xs text-zinc-500">
          “CL site” is required for Craigslist only — it&apos;s the subdomain of
          the local site (e.g. <code>sfbay</code>, <code>losangeles</code>,{" "}
          <code>chicago</code>). Other sources ignore it. “Also search abroad”
          adds one country a day, in rotation, for eBay, Etsy and Reverb; the
          others are US only, or abroad per site for forums. GSA Auctions and
          forums match the query against each listing: <code>*</code> for
          all, <code>lathe|anvil</code> for either. Words are separated by
          commas.
        </p>
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          Heads up: Craigslist often blocks automated requests from a server,
          and its badge above turns red while it does. Its searches return
          nothing then, and its listing checks change nothing.{" "}
          <a href="/submit" className="underline">Submit a Find</a> still takes
          Craigslist links, though while it&apos;s blocked you add the photos
          yourself.
        </p>
      </section>

      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500">
            Saved searches ({searches.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            <form action={addStarterSearches}>
              <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Add starter searches ({STARTER_SEARCHES.length})
              </button>
            </form>
            <form action={runIngestionNow}>
              <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Find candidates now
              </button>
            </form>
          </div>
        </div>

        {searches.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
            No saved searches yet. Add one above, or add the starter set.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {searches.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    “{s.query}”{" "}
                    {!s.active && (
                      <span className="ml-1 rounded bg-zinc-200 px-1.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                        paused
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {SOURCE_LABELS[s.source]}
                    {s.region && ` (${s.region})`} ·{" "}
                    {categories.find((c) => c.key === s.category)?.label ?? s.category} · min ${s.minPrice}{" "}
                    · {s.international && ABROAD_SOURCES.includes(s.source) ? "US and abroad" : "US only"} ·{" "}
                    {s.lastRunAt
                      ? `last run kept ${s.lastCount}`
                      : "never run"}{" "}
                    · {tally(s.id, "APPROVED")} approved, {tally(s.id, "SKIPPED")} skipped
                  </p>
                  {(s.excludeWords.length > 0 || s.boostWords.length > 0) && (
                    <p className="text-xs text-zinc-500">
                      {s.excludeWords.length > 0 && `Rules out: ${s.excludeWords.join(", ")}`}
                      {s.excludeWords.length > 0 && s.boostWords.length > 0 && " · "}
                      {s.boostWords.length > 0 && `Ranks higher: ${s.boostWords.join(", ")}`}
                    </p>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Edit
                    </summary>
                    <form action={updateSavedSearch} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={s.id} />
                      <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
                        Query
                        <input name="query" required defaultValue={s.query} className={`${inputClass} w-full`} />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Category
                        <select name="category" defaultValue={s.category} className={inputClass}>
                          <CategoryOptions options={categories} favorites={favorites} />
                        </select>
                      </label>
                      {s.source === "CRAIGSLIST" && (
                        <label className="flex w-28 flex-col gap-1 text-xs font-medium">
                          CL site
                          <input name="region" required defaultValue={s.region ?? ""} className={inputClass} />
                        </label>
                      )}
                      <label className="flex w-24 flex-col gap-1 text-xs font-medium">
                        Min $
                        <input name="minPrice" type="number" min={100} defaultValue={s.minPrice} className={inputClass} />
                      </label>
                      <label className="flex basis-full flex-col gap-1 text-xs font-medium">
                        Rule out words
                        <input name="excludeWords" defaultValue={s.excludeWords.join(", ")} className={`${inputClass} w-full`} />
                      </label>
                      <label className="flex basis-full flex-col gap-1 text-xs font-medium">
                        Rank higher words
                        <input name="boostWords" defaultValue={s.boostWords.join(", ")} className={`${inputClass} w-full`} />
                      </label>
                      {ABROAD_SOURCES.includes(s.source) && (
                        <label className="flex items-center gap-2 text-xs font-medium">
                          <input type="checkbox" name="international" defaultChecked={s.international} />
                          Also search abroad
                        </label>
                      )}
                      <button className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black">
                        Save
                      </button>
                    </form>
                  </details>
                </div>
                <div className="flex items-center gap-2">
                  <form action={toggleSavedSearch}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                      {s.active ? "Pause" : "Resume"}
                    </button>
                  </form>
                  <form action={deleteSavedSearch}>
                    <input type="hidden" name="id" value={s.id} />
                    <ConfirmButton
                      message={`Delete saved search “${s.query}”?`}
                      className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                    >
                      Delete
                    </ConfirmButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
