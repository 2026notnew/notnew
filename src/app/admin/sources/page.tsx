import Link from "next/link";
import type { Metadata } from "next";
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
import { QUEUE } from "@/lib/sourcing/config";
import { STARTER_SEARCHES } from "@/lib/sourcing/starter-searches";
import { SOURCE_LABELS } from "@/lib/categories";
import { categoryOptions } from "@/lib/categories-db";
import { ConfirmButton } from "@/components/ConfirmButton";
import { ebayAdapter } from "@/lib/ingest/ebay";
import { etsyAdapter } from "@/lib/ingest/etsy";

export const metadata: Metadata = { title: "Sources — NotNew" };

const inputClass =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export default async function AdminSourcesPage() {
  await requireAdmin();
  const categories = await categoryOptions();

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [searches, queuedToday, history] = await Promise.all([
    prisma.savedSearch.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.queueItem.count({ where: { queuedAt: { gte: startOfToday } } }),
    prisma.queueItem.groupBy({
      by: ["searchId", "status"],
      where: { status: { in: ["APPROVED", "SKIPPED"] }, searchId: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const tally = (id: string, status: "APPROVED" | "SKIPPED") =>
    history.find((h) => h.searchId === id && h.status === status)?._count._all ?? 0;
  const usShare = Math.round(QUEUE.usShare * 100);

  const ebayReady = ebayAdapter.isConfigured();
  const etsyReady = etsyAdapter.isConfigured();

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
        <span
          className={`rounded px-2 py-1 font-semibold ${ebayReady ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}
        >
          eBay {ebayReady ? "connected" : "not configured"}
        </span>
        <span
          className={`rounded px-2 py-1 font-semibold ${etsyReady ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}
        >
          Etsy {etsyReady ? "connected" : "not configured"}
        </span>
      </div>

      {(!ebayReady || !etsyReady) && (
        <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          To enable a source, add its credentials to <code>.env.local</code>:{" "}
          eBay needs <code>EBAY_CLIENT_ID</code> + <code>EBAY_CLIENT_SECRET</code>
          ; Etsy needs <code>ETSY_API_KEY</code>. Searches for unconfigured or
          unsupported sources sit idle.
        </div>
      )}

      <section className="mb-10 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-500">
          Add a saved search
        </h2>
        <form action={createSavedSearch} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Source
            <select name="source" defaultValue="EBAY" className={inputClass}>
              {Object.entries(SOURCE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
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
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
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
          <code>chicago</code>). eBay and Etsy ignore it. “Also search abroad”
          adds one country a day, in rotation, for eBay and Etsy; Craigslist is
          US only. Words are separated by commas.
        </p>
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          Heads up: Craigslist actively blocks automated requests, so its
          searches often return nothing from a server. Pasting an individual
          Craigslist link into <a href="/submit" className="underline">Submit a
          Find</a> still works reliably — that&apos;s the dependable path for CL.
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
                    · {s.international && s.source !== "CRAIGSLIST" ? "US and abroad" : "US only"} ·{" "}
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
                          {categories.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                            </option>
                          ))}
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
                      {s.source !== "CRAIGSLIST" && (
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
