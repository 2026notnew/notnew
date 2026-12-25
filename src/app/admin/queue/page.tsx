import Link from "next/link";
import type { Origin, Prisma, QueueItem } from "@prisma/client";
import { CategoryPicker } from "@/components/CategoryPicker";
import { CategorySelect } from "@/components/CategorySelect";
import { categoryOptions, favoriteCategoryKeys } from "@/lib/categories-db";
import type { CategoryOption } from "@/lib/categories";
import { NO_PHOTO_MSG } from "@/lib/photos";
import { childLabel } from "@/lib/children";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import {
  approveQueueItem,
  skipQueueItem,
  rewriteQueueFind,
  postQueueFind,
  postAllReady,
  dropQueueFind,
} from "@/lib/queue-actions";
import { sourceLabel } from "@/lib/categories";
import { categoryMaps } from "@/lib/categories-db";
import { ConfirmButton } from "@/components/ConfirmButton";
import { QueueRefresher } from "@/components/QueueRefresher";
import { QUEUE } from "@/lib/sourcing/config";
import { VOICES, VOICE_BY_ID, eraLabel } from "@/lib/sourcing/voices";
import { listedAgo, priceLine } from "@/lib/sourcing/format";
import { descriptionsEnabled } from "@/lib/sourcing/describe";
import { QueueBulkList, type QueueRow } from "@/components/QueueBulkList";
import {
  QUEUE_SORTS,
  hasFilters,
  parseQueueFilter,
  parseQueueSort,
  queueFilterQuery,
  queueOrderBy,
  queueSortHref,
  queueWhere,
  type QueueFilter,
  type QueueSort,
  type QueueSortKey,
} from "@/lib/queue-filter";
import { SOURCE_LABELS } from "@/lib/categories";
import { countryName } from "@/lib/country";
import { HoldBadge } from "@/components/HoldBadge";
import { REJECT_REASONS } from "@/lib/moderation-log";

export const metadata: Metadata = { title: "Daily queue — NotNew" };

const PAGE_SIZE = 100;
const LIST_SIZE = 200;
const selectClass =
  "rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900";
const quietButton =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";

function VoiceSelect({ defaultValue = "rotate" }: { defaultValue?: string }) {
  return (
    <select name="voice" defaultValue={defaultValue} className={selectClass} aria-label="Author">
      <option value="rotate">Next author in rotation</option>
      {VOICES.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </select>
  );
}

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const tree = (await categoryMaps()).all;
  const labels = new Map(tree.map((c) => [c.key, c.label]));
  const options = await categoryOptions();
  const favorites = await favoriteCategoryKeys();
  await requireAdmin();
  const params = await searchParams;
  const { page: pageRaw, origin: originRaw, nophoto } = params;
  const page = Math.max(1, Number(pageRaw) || 1);
  const show: "all" | "human" | "automated" =
    originRaw === "human" || originRaw === "automated" ? originRaw : "all";
  const cards = params.view === "cards";
  const filter = parseQueueFilter(params);
  if (!cards) return <QueueListPage filter={filter} sort={parseQueueSort(params)} page={page} nophoto={nophoto} tree={tree} labels={labels} options={options} favorites={favorites} />;

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const [ready, humanQueued, queued, humanWaiting, waiting, approvedToday, skippedToday, searches] = await Promise.all([
    prisma.find.findMany({
      where: { status: "DRAFT", queueItem: { isNot: null } },
      orderBy: { createdAt: "asc" },
      include: { queueItem: { select: { priceText: true, abroad: true } } },
    }),
    // People's submissions are few and go first, unpaged.
    show === "automated"
      ? Promise.resolve([])
      : prisma.queueItem.findMany({
          where: { status: "QUEUED", origin: "HUMAN" },
          orderBy: [{ queuedAt: "desc" }, { score: "desc" }],
        }),
    show === "human"
      ? Promise.resolve([])
      : prisma.queueItem.findMany({
          where: { status: "QUEUED", origin: "AUTOMATED" },
          orderBy: [{ queuedAt: "desc" }, { score: "desc" }],
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
        }),
    prisma.queueItem.count({ where: { status: "QUEUED", origin: "HUMAN" } }),
    prisma.queueItem.count({ where: { status: "QUEUED", origin: "AUTOMATED" } }),
    prisma.queueItem.count({ where: { status: "APPROVED", reviewedAt: { gte: today } } }),
    prisma.queueItem.count({ where: { status: "SKIPPED", reviewedAt: { gte: today } } }),
    prisma.savedSearch.count({ where: { active: true } }),
  ]);

  const pages = Math.ceil(waiting / PAGE_SIZE);
  const qs = (n: number) => `/admin/queue?view=cards&page=${n}${show === "all" ? "" : `&origin=${show}`}`;
  const writing = ready.some((f) => f.description === "");
  const usShare = Math.round(QUEUE.usShare * 100);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <QueueRefresher active={writing} />

      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
            ← Moderation
          </Link>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Daily queue</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {waiting + humanWaiting} to review · {approvedToday} approved and {skippedToday} skipped today ·{" "}
            {QUEUE.dailySize} new each morning, {usShare}% US. Unreviewed picks drop off after{" "}
            {QUEUE.reviewDays} days.
          </p>
        </div>
        <Link href="/admin/sources" className={`${quietButton} shrink-0`}>
          Searches ({searches}) →
        </Link>
        <Link href="/admin/queue" className={`${quietButton} shrink-0`}>
          List view
        </Link>
      </header>

      {nophoto && (
        <div role="alert" className="mb-6 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <strong>Not posted: “{nophoto}” has no photo.</strong> {NO_PHOTO_MSG} Skip it, or drop the draft and add it by hand with a photo.
        </div>
      )}
      {!descriptionsEnabled() && (
        <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Descriptions are a plain line until <code>ANTHROPIC_API_KEY</code> is in{" "}
          <code>.env.local</code>. You can still edit and post them.
        </div>
      )}

      {ready.length > 0 && (
        <section className="mb-12">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500">
              Ready to post ({ready.length})
            </h2>
            <form action={postAllReady}>
              <ConfirmButton
                message="Post every approved find whose description is written?"
                className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-500"
              >
                Post all ready
              </ConfirmButton>
            </form>
          </div>

          <ul className="flex flex-col gap-4">
            {ready.map((f) => {
              const cover = f.images[0] ?? f.sourceImages[0];
              const author = f.voice ? VOICE_BY_ID.get(f.voice)?.name : null;
              return (
                <li
                  key={f.id}
                  className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 sm:flex-row dark:border-zinc-800"
                >
                  <div className="aspect-square w-full shrink-0 overflow-hidden rounded-md bg-zinc-100 sm:w-40 dark:bg-zinc-900">
                    {cover && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cover} alt={f.title} loading="lazy" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">
                      {f.title} <OriginLabel origin={f.origin} />
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {labels.get(f.category) ?? f.category} · {sourceLabel(f.sourceSite, f.sourceName, f.url)} ·{" "}
                      {priceLine(f.price, f.queueItem?.priceText) ?? "no price"}
                      {f.eraTag && ` · ${f.eraTag}`}
                      {author && ` · by ${author}`} ·{" "}
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Open listing
                      </a>
                    </p>
                    <CategoryPicker item={`f:${f.id}`} current={f.category} options={options} favorites={favorites} className="mt-2" />

                    {f.description === "" ? (
                      <p className="mt-3 text-sm italic text-zinc-500">
                        {author ?? "The author"} is writing this one…
                      </p>
                    ) : (
                      <form action={postQueueFind} className="mt-3 flex flex-col gap-2">
                        <input type="hidden" name="findId" value={f.id} />
                        <textarea
                          name="description"
                          defaultValue={f.description}
                          rows={f.featured ? 10 : 4}
                          required
                          minLength={20}
                          className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            disabled={!f.hasPhoto}
                            title={f.hasPhoto ? "" : NO_PHOTO_MSG}
                            className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-500 disabled:opacity-40"
                          >
                            Post
                          </button>
                          {!f.hasPhoto && <span className="text-xs font-semibold text-red-700 dark:text-red-400">No photo</span>}
                          <label className="flex items-center gap-1 text-xs text-zinc-500">
                            <input type="checkbox" name="featured" defaultChecked={f.featured} />
                            Feature
                          </label>
                          {f.featuredReason && <span className="text-xs text-amber-800 dark:text-amber-300">{f.featuredReason}</span>}
                        </div>
                      </form>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <form action={rewriteQueueFind} className="flex items-center gap-2">
                        <input type="hidden" name="findId" value={f.id} />
                        <VoiceSelect />
                        <button className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                          Rewrite
                        </button>
                      </form>
                      <form action={dropQueueFind}>
                        <input type="hidden" name="findId" value={f.id} />
                        <ConfirmButton
                          message={`Drop “${f.title}”? It won't come back.`}
                          className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                        >
                          Drop
                        </ConfirmButton>
                      </form>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <nav className="mb-6 flex flex-wrap items-center gap-2 text-sm" aria-label="Show">
        {(
          [
            ["all", "All", waiting + humanWaiting],
            ["human", "Human", humanWaiting],
            ["automated", "Automated", waiting],
          ] as const
        ).map(([key, label, n]) => (
          <Link
            key={key}
            href={key === "all" ? "/admin/queue?view=cards" : `/admin/queue?view=cards&origin=${key}`}
            className={`rounded-full border px-3 py-1 ${
              show === key
                ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black"
                : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {label} ({n})
          </Link>
        ))}
      </nav>

      {show !== "automated" && (
        <section className="mb-10">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
            Human submissions ({humanWaiting})
          </h2>
          {humanQueued.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 py-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
              No human submissions waiting.
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {humanQueued.map((q) => (
                <QueueCard key={q.id} q={q} now={now} labels={labels} options={options} favorites={favorites} />
              ))}
            </ul>
          )}
        </section>
      )}

      {show === "all" && <hr className="mb-10 border-t-2 border-zinc-300 dark:border-zinc-700" />}

      {show !== "human" && (
      <section>
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
          Automated finds ({waiting})
        </h2>

        {queued.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
            Nothing waiting. The next batch arrives tomorrow morning, or press “Find
            candidates now” on <Link href="/admin/sources" className="underline">Sources</Link>.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {queued.map((q) => (
              <QueueCard key={q.id} q={q} now={now} labels={labels} options={options} favorites={favorites} />
            ))}
          </ul>
        )}

        {pages > 1 && (
          <nav className="mt-6 flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link href={qs(page - 1)} className="hover:underline">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-zinc-500">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Link href={qs(page + 1)} className="hover:underline">
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
      )}
    </main>
  );
}

function ReasonSelect() {
  return (
    <select name="reason" defaultValue="" className={selectClass} aria-label="Reason (optional)">
      <option value="">Reason…</option>
      {REJECT_REASONS.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}

function OriginLabel({ origin }: { origin: Origin }) {
  return origin === "HUMAN" ? (
    <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:bg-sky-950 dark:text-sky-300">
      Human
    </span>
  ) : (
    <span className="ml-1 rounded bg-zinc-100 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
      Automated
    </span>
  );
}

function QueueCard({
  q,
  now,
  labels,
  options,
  favorites,
}: {
  q: QueueItem;
  now: Date;
  labels: Map<string, string>;
  options: CategoryOption[];
  favorites: string[];
}) {
  const era = eraLabel(q.eraYear);
  const ago = listedAgo(q.listedAt, now);
  return (
    <li className="flex flex-col overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <a
        href={q.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="relative block aspect-[4/3] bg-zinc-100 dark:bg-zinc-900"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={q.imageUrl} alt={q.title} loading="lazy" className="h-full w-full object-cover" />
        {q.abroad && (
          <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">
            {q.country ?? "Abroad"}
          </span>
        )}
      </a>
      <div className="flex flex-1 flex-col p-3">
        <h3 className="line-clamp-2 text-sm font-semibold">
          {q.title} <OriginLabel origin={q.origin} />
        </h3>
        <p className="mt-1 text-xs text-zinc-500">
          <strong className="text-zinc-700 dark:text-zinc-300">
            {priceLine(q.priceUsd, q.priceText) ?? "no price"}
          </strong>{" "}
          · {sourceLabel(q.source, q.sourceName, q.url)}
          {q.theme && ` · ${q.theme}`}
          {q.location && ` · ${q.location}`}
        </p>
        <p className="mt-0.5 text-xs text-zinc-500">
          {labels.get(q.category) ?? q.category}
          {q.subcategories.map((s) => ` › ${childLabel(s)}`).join("")}
          {era && ` · ${era}`}
          {ago && ` · listed ${ago}`}
          {q.sourceImages.length > 0 && ` · ${q.sourceImages.length + 1} photos`}
        </p>
        {q.description && (
          <p className="mt-2 line-clamp-3 text-xs italic text-zinc-600 dark:text-zinc-400" title={q.description}>
            {VOICE_BY_ID.get(q.voice ?? "")?.name ?? "Finder"}: {q.description}
          </p>
        )}
        {q.holdReason && <HoldBadge reason={q.holdReason} block />}
        {q.suggestedFeatured && (
          <p className="mt-2 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <strong className="font-bold uppercase tracking-wide">Suggested feature</strong>
            {q.featuredReason && <> · {q.featuredReason}</>}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <CategoryPicker item={`q:${q.id}`} current={q.category} options={options} favorites={favorites} />
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
          <form action={approveQueueItem} className="flex items-center gap-2">
            <input type="hidden" name="id" value={q.id} />
            <VoiceSelect />
            <button className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500">
              Approve
            </button>
            <button
              name="featured"
              value="on"
              title="Approve and feature on the home page, with the long write-up"
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                q.suggestedFeatured
                  ? "bg-amber-500 text-black hover:bg-amber-400"
                  : "border border-amber-400 text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950"
              }`}
            >
              Feature
            </button>
          </form>
          <form action={skipQueueItem} className="flex items-center gap-1">
            <input type="hidden" name="id" value={q.id} />
            <ReasonSelect />
            <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              Skip
            </button>
          </form>
        </div>
      </div>
    </li>
  );
}

/** The default view: filters, then one dense list for bulk review (QueueBulkList). */
/**
 * Category order by the names people see (Motoring › Cars), which keys don't
 * follow. Reads the matching ids, sorts them here, then loads one page.
 */
async function pageByCategoryName(
  where: Prisma.QueueItemWhereInput,
  dir: "asc" | "desc",
  page: number,
  labels: Map<string, string>,
  tree: { key: string; parentKey: string | null }[],
) {
  const parent = new Map(tree.map((c) => [c.key, c.parentKey]));
  const path = (k: string) => {
    const out: string[] = [];
    for (let at: string | null | undefined = k; at && out.length < 8; at = parent.get(at)) out.unshift(labels.get(at) ?? at);
    return out.join(" › ");
  };
  const all = await prisma.queueItem.findMany({ where, select: { id: true, category: true, queuedAt: true, score: true } });
  const names = new Map<string, string>();
  const name = (k: string) => names.get(k) ?? names.set(k, path(k)).get(k)!;
  all.sort(
    (a, b) =>
      (dir === "asc" ? 1 : -1) * name(a.category).localeCompare(name(b.category), "en") ||
      (b.queuedAt?.getTime() ?? 0) - (a.queuedAt?.getTime() ?? 0) ||
      b.score - a.score,
  );
  const ids = all.slice((page - 1) * LIST_SIZE, page * LIST_SIZE).map((x) => x.id);
  const rows = await prisma.queueItem.findMany({ where: { id: { in: ids } } });
  const at = new Map(ids.map((id, i) => [id, i]));
  return rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
}

async function QueueListPage({
  filter,
  sort,
  page,
  nophoto,
  tree,
  labels,
  options,
  favorites,
}: {
  filter: QueueFilter;
  sort: QueueSort | null;
  page: number;
  nophoto?: string;
  tree: { key: string; parentKey: string | null }[];
  labels: Map<string, string>;
  options: CategoryOption[];
  favorites: string[];
}) {
  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const where = queueWhere(filter, tree);

  const [items, matching, waiting, drafts, approvedToday, skippedToday, bySource, byCountry, byCategory, byRule] = await Promise.all([
    sort?.by === "category" ? pageByCategoryName(where, sort.dir, page, labels, tree) : prisma.queueItem.findMany({
      where,
      orderBy: queueOrderBy(sort),
      skip: (page - 1) * LIST_SIZE,
      take: LIST_SIZE,
    }),
    prisma.queueItem.count({ where }),
    prisma.queueItem.count({ where: { status: "QUEUED" } }),
    prisma.find.count({ where: { status: "DRAFT", queueItem: { isNot: null } } }),
    prisma.queueItem.count({ where: { status: "APPROVED", reviewedAt: { gte: today } } }),
    prisma.queueItem.count({ where: { status: "SKIPPED", reviewedAt: { gte: today } } }),
    prisma.queueItem.groupBy({ by: ["source", "sourceName"], where: { status: "QUEUED" }, _count: true }),
    prisma.queueItem.groupBy({ by: ["country"], where: { status: "QUEUED" }, _count: true }),
    prisma.queueItem.groupBy({ by: ["category"], where: { status: "QUEUED" }, _count: true }),
    prisma.queueItem.groupBy({ by: ["ruleId", "holdReason"], where: { status: "QUEUED", ruleId: { not: null } }, _count: true }),
  ]);
  const holds = [...byRule
    .reduce((m, r) => m.set(r.ruleId!, { label: (r.holdReason ?? r.ruleId!).replace(/ \(".*"\)$/, ""), n: (m.get(r.ruleId!)?.n ?? 0) + r._count }), new Map<string, { label: string; n: number }>())]
    .sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }));
  const heldTotal = holds.reduce((n, [, h]) => n + h.n, 0);

  const sources = bySource
    .map((s) => ({
      value: s.source === "OTHER" || s.source === "FORUMS" ? `${s.source}:${s.sourceName ?? ""}` : s.source,
      label: s.source === "OTHER" || s.source === "FORUMS" ? s.sourceName || SOURCE_LABELS[s.source] : SOURCE_LABELS[s.source],
      n: s._count,
    }))
    // eBay and the other named sites are one entry each, whatever their shop.
    .reduce<{ value: string; label: string; n: number }[]>((acc, s) => {
      const had = acc.find((a) => a.value === s.value);
      if (had) had.n += s.n;
      else acc.push(s);
      return acc;
    }, [])
    .sort((a, b) => a.label.localeCompare(b.label));
  const countries = byCountry
    .map((c) => ({ value: c.country ?? "none", label: c.country ? countryName(c.country) : "Unknown", n: c._count }))
    .sort((a, b) => b.n - a.n);
  const catCounts = new Map(byCategory.map((c) => [c.category, c._count]));

  const rows: QueueRow[] = items.map((q) => {
    const era = eraLabel(q.eraYear);
    const ago = listedAgo(q.listedAt, now);
    return {
      id: q.id,
      title: q.title,
      url: q.url,
      imageUrl: q.imageUrl,
      human: q.origin === "HUMAN",
      price: priceLine(q.priceUsd, q.priceText),
      source: sourceLabel(q.source, q.sourceName, q.url),
      category: q.category,
      categoryLabel: [labels.get(q.category) ?? q.category, ...q.subcategories.map(childLabel)].join(" › "),
      country: q.country,
      meta: [era, ago && `listed ${ago}`, q.sourceImages.length > 0 && `${q.sourceImages.length + 1} photos`, q.theme]
        .filter(Boolean)
        .join(" · "),
      extra: [era, ago && `listed ${ago}`, q.sourceImages.length > 0 && `${q.sourceImages.length + 1} photos`, q.theme].filter(Boolean).join(" · "),
      added: q.queuedAt ? listedAgo(q.queuedAt, now) : null,
      suggestedFeatured: q.suggestedFeatured,
      featuredReason: q.featuredReason,
      description: q.description ? `${VOICE_BY_ID.get(q.voice ?? "")?.name ?? "Finder"}: ${q.description}` : null,
      hold: q.holdReason,
    };
  });

  const pages = Math.ceil(matching / LIST_SIZE);
  const sortQs: Record<string, string> = sort ? { sort: sort.by, dir: sort.dir } : {};
  const sortHrefs = Object.fromEntries(
    (Object.keys(QUEUE_SORTS) as QueueSortKey[]).map((k) => [k, queueSortHref(filter, sort, k)]),
  ) as Record<QueueSortKey, string>;
  const field = "rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <main className="mx-auto max-w-screen-2xl px-4 py-6">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
            ← Moderation
          </Link>
          <h1 className="mt-1 text-2xl font-black tracking-tight">Daily queue</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {`${waiting.toLocaleString("en-US")} to review · ${approvedToday} approved and ${skippedToday} rejected today. `}
            Approve and Feature post right away, with the finder&apos;s write-up or a plain line you can edit on the find&apos;s page.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link href="/admin/queue?view=cards" className={quietButton}>
            Card view{drafts ? ` (${drafts} drafts to post)` : ""}
          </Link>
          <Link href="/admin/sources" className={quietButton}>
            Searches →
          </Link>
        </div>
      </header>

      {nophoto && (
        <div role="alert" className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <strong>Not posted: “{nophoto}” has no photo.</strong> {NO_PHOTO_MSG}
        </div>
      )}

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-800">
        <label className="flex flex-col gap-1">
          From
          <select name="origin" defaultValue={filter.origin ?? ""} className={field}>
            <option value="">Everyone</option>
            <option value="human">Human</option>
            <option value="automated">Automated</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Source
          <select name="source" defaultValue={filter.source ?? ""} className={`${field} max-w-[14rem]`}>
            <option value="">Any source</option>
            {sources.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label} ({s.n})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Category
          <CategorySelect
            name="category"
            defaultValue={filter.category ?? ""}
            empty="Any category"
            options={options}
            favorites={favorites}
            suffixes={Object.fromEntries([...catCounts].map(([k, n]) => [k, ` (${n})`]))}
            className={`${field} w-[14rem] max-w-[14rem]`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Country
          <select name="country" defaultValue={filter.country ?? ""} className={field}>
            <option value="">Anywhere</option>
            {countries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label} ({c.n})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Price $
          <span className="flex items-center gap-1">
            <input name="min" type="number" min={0} defaultValue={filter.min} placeholder="min" className={`${field} w-20`} />
            –
            <input name="max" type="number" min={0} defaultValue={filter.max} placeholder="max" className={`${field} w-20`} />
          </span>
        </label>
        <label className="flex flex-col gap-1">
          Suggested feature
          <select name="feat" defaultValue={filter.feat ?? ""} className={field}>
            <option value="">Either</option>
            <option value="yes">Suggested</option>
            <option value="no">Not suggested</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Rule hold
          <select name="rule" defaultValue={filter.rule ?? ""} className={`${field} max-w-[14rem]`}>
            <option value="">Any</option>
            <option value="held">Held by any rule ({heldTotal})</option>
            {holds.map(([id, h]) => (
              <option key={id} value={id}>
                {h.label} ({h.n})
              </option>
            ))}
          </select>
        </label>
        {sort && (
          <>
            <input type="hidden" name="sort" value={sort.by} />
            <input type="hidden" name="dir" value={sort.dir} />
          </>
        )}
        <button className="rounded-md bg-zinc-900 px-3 py-1.5 font-semibold text-white dark:bg-white dark:text-black">Filter</button>
        {(hasFilters(filter) || filter.origin) && (
          <Link href="/admin/queue" className="px-2 py-1.5 text-zinc-500 hover:underline">
            Clear
          </Link>
        )}
        <span className="ml-auto self-center text-zinc-500">{matching.toLocaleString("en-US")} match</span>
      </form>

      <QueueBulkList
        rows={rows}
        filter={filter}
        matching={matching}
        options={options}
        favorites={favorites}
        sort={sort}
        sortHrefs={sortHrefs}
        resetHref={queueFilterQuery(filter)}
      />

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link href={queueFilterQuery(filter, { ...sortQs, page: page - 1 })} className="hover:underline">
              {sort ? "← Previous" : "← Newer"}
            </Link>
          ) : (
            <span />
          )}
          <span className="text-zinc-500">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={queueFilterQuery(filter, { ...sortQs, page: page + 1 })} className="hover:underline">
              {sort ? "Next →" : "Older →"}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </main>
  );
}
