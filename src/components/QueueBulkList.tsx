"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CategoryOption } from "@/lib/categories";
import { CategoryPicker } from "@/components/CategoryPicker";
import { bulkQueue, type BulkAction, type BulkResult } from "@/lib/queue-bulk-actions";
import type { QueueFilter } from "@/lib/queue-filter";
import { HoldBadge } from "@/components/HoldBadge";
import { REJECT_REASONS } from "@/lib/moderation-log";

export type QueueRow = {
  id: string;
  title: string;
  url: string;
  imageUrl: string;
  human: boolean;
  price: string | null;
  source: string;
  category: string;
  categoryLabel: string;
  country: string | null;
  meta: string; // era, listed ago, photos
  suggestedFeatured: boolean;
  featuredReason: string | null;
  description: string | null; // the finder's, with its author
  hold: string | null; // a review rule's reason, from config/moderation-rules.json
};

const VERB: Record<BulkAction, string> = { approve: "Approved", feature: "Featured", reject: "Rejected" };

/**
 * The queue as a dense list for bulk review. Tick finds (shift-click for a
 * range) or act on the whole filtered set. Keys: J/K move, X ticks, A/R/F
 * approve, reject or feature the ticked finds, or the current one if none.
 */
export function QueueBulkList({
  rows,
  filter,
  matching,
  options,
  favorites,
}: {
  rows: QueueRow[];
  filter: QueueFilter;
  matching: number; // every waiting find the filter matches, all pages
  options: CategoryOption[];
  favorites: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const anchor = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const visible = rows.filter((r) => !hidden.has(r.id));
  const at = Math.min(cursor, Math.max(0, visible.length - 1));
  const picked = visible.filter((r) => selected.has(r.id));

  const run = useCallback(
    (action: BulkAction, target: { ids: string[] } | "filter") => {
      const ids = target === "filter" ? null : target.ids;
      if (ids && ids.length === 0) return;
      if (ids) setHidden((h) => new Set([...h, ...ids]));
      setSelected(new Set());
      startTransition(async () => {
        try {
          const r: BulkResult = await bulkQueue(action, ids ? { ids } : { filter }, action === "reject" ? reason || undefined : undefined);
          setNote(
            `${VERB[action]} ${r.done}.` +
              (r.noPhoto ? ` ${r.noPhoto} left in the queue: no photo.` : "") +
              (r.gone ? ` ${r.gone} were already reviewed.` : ""),
          );
          if (ids && r.noPhoto) setHidden((h) => new Set([...h].filter((id) => !ids.includes(id))));
        } catch {
          setNote("That didn't go through. Nothing was lost: try again.");
          if (ids) setHidden((h) => new Set([...h].filter((id) => !ids.includes(id))));
        }
        router.refresh();
      });
    },
    [filter, router, reason],
  );

  const toggle = useCallback(
    (i: number, range: boolean) => {
      const row = visible[i];
      if (!row) return;
      // Read now: the updater runs later, after anchor has moved to i.
      const from = range ? anchor.current : null;
      setSelected((s) => {
        const next = new Set(s);
        const on = !s.has(row.id);
        if (from !== null) {
          const [a, b] = [from, i].sort((x, y) => x - y);
          for (const r of visible.slice(a, b + 1)) {
            if (on) next.add(r.id);
            else next.delete(r.id);
          }
        } else if (on) next.add(row.id);
        else next.delete(row.id);
        return next;
      });
      anchor.current = i;
      setCursor(i);
    },
    [visible],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || pending) return;
      const t = e.target as HTMLElement;
      if (t.closest("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
      const key = e.key.toLowerCase();
      const target = () => ({ ids: picked.length ? picked.map((r) => r.id) : visible[at] ? [visible[at].id] : [] });
      if (key === "j" || key === "k") {
        e.preventDefault();
        setCursor(Math.max(0, Math.min(visible.length - 1, at + (key === "j" ? 1 : -1))));
      } else if (key === "x") {
        e.preventDefault();
        toggle(at, e.shiftKey);
      } else if (key === "a") run("approve", target());
      else if (key === "r") run("reject", target());
      else if (key === "f") run("feature", target());
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, picked, visible, toggle, run, pending]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const allOnPage = visible.length > 0 && picked.length === visible.length;
  const button = "rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-40";
  const across = matching > visible.length;

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-2 mb-2 flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white/95 px-2 py-2 text-sm backdrop-blur dark:border-zinc-800 dark:bg-black/90">
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            checked={allOnPage}
            onChange={() => setSelected(allOnPage ? new Set() : new Set(visible.map((r) => r.id)))}
            aria-label="Select all on this page"
          />
          {picked.length ? `${picked.length} ticked` : `All ${visible.length} on this page`}
        </label>
        <button disabled={!picked.length || pending} onClick={() => run("approve", { ids: picked.map((r) => r.id) })} className={`${button} bg-green-600 text-white hover:bg-green-500`}>
          Approve
        </button>
        <button disabled={!picked.length || pending} onClick={() => run("feature", { ids: picked.map((r) => r.id) })} className={`${button} bg-amber-500 text-black hover:bg-amber-400`}>
          Feature
        </button>
        <button disabled={!picked.length || pending} onClick={() => run("reject", { ids: picked.map((r) => r.id) })} className={`${button} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800`}>
          Reject
        </button>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-label="Reason for rejects (optional)"
          title="Saved with every reject until you change it"
          className="rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
        >
          <option value="">Reject reason…</option>
          {REJECT_REASONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        {across && (
          <span className="ml-2 flex items-center gap-1 border-l border-zinc-300 pl-3 text-xs dark:border-zinc-700">
            All {matching.toLocaleString("en-US")} matching:
            {(["approve", "reject"] as const).map((a) => (
              <button
                key={a}
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`${a === "approve" ? "Approve and post" : "Reject"} all ${matching.toLocaleString("en-US")} finds that match these filters, on every page?`))
                    run(a, "filter");
                }}
                className={`${button} border ${a === "approve" ? "border-green-600 text-green-700 dark:text-green-400" : "border-zinc-300 dark:border-zinc-700"}`}
              >
                {a === "approve" ? "Approve all" : "Reject all"}
              </button>
            ))}
          </span>
        )}
        <span className="ml-auto text-xs text-zinc-500">
          {pending ? "Working…" : note ?? "J/K move · X tick · A approve · R reject · F feature · shift-click a range"}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          Nothing waiting here.
        </p>
      ) : (
        <ul ref={listRef} className="divide-y divide-zinc-100 dark:divide-zinc-900">
          {visible.map((r, i) => (
            <li
              key={r.id}
              data-row={i}
              onClick={() => setCursor(i)}
              className={`flex items-center gap-3 px-2 py-0.5 text-sm ${
                i === at ? "bg-sky-50 ring-1 ring-inset ring-sky-300 dark:bg-sky-950/40 dark:ring-sky-800" : ""
              } ${selected.has(r.id) ? "bg-green-50 dark:bg-green-950/30" : ""}`}
            >
              <input
                type="checkbox"
                checked={selected.has(r.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(i, e.shiftKey);
                }}
                onChange={() => {}}
                aria-label={`Select ${r.title}`}
              />
              <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.imageUrl} alt="" loading="lazy" className="h-9 w-9 rounded object-cover" />
              </a>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="truncate font-medium hover:underline" title={r.title}>
                    {r.title}
                  </a>
                  {r.human && (
                    <span className="shrink-0 rounded bg-sky-100 px-1 text-[10px] font-bold uppercase text-sky-800 dark:bg-sky-950 dark:text-sky-300">Human</span>
                  )}
                  {r.hold && <HoldBadge reason={r.hold} />}
                  {r.suggestedFeatured && (
                    <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-bold uppercase text-amber-900 dark:bg-amber-950 dark:text-amber-200" title={r.featuredReason ?? ""}>
                      Suggested feature
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-zinc-500" title={r.description ?? ""}>
                  <strong className="text-zinc-700 dark:text-zinc-300">{r.price ?? "no price"}</strong> · {r.source} · {r.categoryLabel}
                  {r.country && ` · ${r.country}`}
                  {r.meta && ` · ${r.meta}`}
                  {r.description && <span className="italic"> · {r.description}</span>}
                </p>
              </div>
              <CategoryPicker item={`q:${r.id}`} current={r.category} options={options} favorites={favorites} className="hidden shrink-0 lg:flex" />
              <div className="flex shrink-0 gap-1">
                <button disabled={pending} onClick={() => run("approve", { ids: [r.id] })} title="Approve (A)" className={`${button} bg-green-600 text-white hover:bg-green-500`}>
                  A
                </button>
                <button disabled={pending} onClick={() => run("feature", { ids: [r.id] })} title="Feature (F)" className={`${button} ${r.suggestedFeatured ? "bg-amber-500 text-black" : "border border-amber-400 text-amber-800 dark:text-amber-300"}`}>
                  F
                </button>
                <button disabled={pending} onClick={() => run("reject", { ids: [r.id] })} title="Reject (R)" className={`${button} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800`}>
                  R
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
