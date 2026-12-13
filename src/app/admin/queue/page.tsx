import Link from "next/link";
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
import { CATEGORY_BY_VALUE, sourceLabel } from "@/lib/categories";
import { ConfirmButton } from "@/components/ConfirmButton";
import { QueueRefresher } from "@/components/QueueRefresher";
import { QUEUE } from "@/lib/sourcing/config";
import { VOICES, VOICE_BY_ID, eraLabel } from "@/lib/sourcing/voices";
import { listedAgo, priceLine } from "@/lib/sourcing/format";
import { descriptionsEnabled } from "@/lib/sourcing/describe";

export const metadata: Metadata = { title: "Daily queue — NotNew" };

const PAGE_SIZE = 100;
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
  searchParams: Promise<{ page?: string }>;
}) {
  await requireAdmin();
  const { page: pageRaw } = await searchParams;
  const page = Math.max(1, Number(pageRaw) || 1);

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const [ready, queued, waiting, approvedToday, skippedToday, searches] = await Promise.all([
    prisma.find.findMany({
      where: { status: "DRAFT", queueItem: { isNot: null } },
      orderBy: { createdAt: "asc" },
      include: { queueItem: { select: { priceText: true, abroad: true } } },
    }),
    prisma.queueItem.findMany({
      where: { status: "QUEUED" },
      orderBy: [{ queuedAt: "desc" }, { score: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.queueItem.count({ where: { status: "QUEUED" } }),
    prisma.queueItem.count({ where: { status: "APPROVED", reviewedAt: { gte: today } } }),
    prisma.queueItem.count({ where: { status: "SKIPPED", reviewedAt: { gte: today } } }),
    prisma.savedSearch.count({ where: { active: true } }),
  ]);

  const pages = Math.ceil(waiting / PAGE_SIZE);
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
            {waiting} to review · {approvedToday} approved and {skippedToday} skipped today ·{" "}
            {QUEUE.dailySize} new each morning, {usShare}% US. Unreviewed picks drop off after{" "}
            {QUEUE.reviewDays} days.
          </p>
        </div>
        <Link href="/admin/sources" className={`${quietButton} shrink-0`}>
          Searches ({searches}) →
        </Link>
      </header>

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
                      <img src={cover} alt={f.title} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{f.title}</h3>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {CATEGORY_BY_VALUE.get(f.category)?.label} · {sourceLabel(f.sourceSite, f.sourceName)} ·{" "}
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
                          rows={4}
                          required
                          minLength={20}
                          className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <button className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-500">
                            Post
                          </button>
                          <label className="flex items-center gap-1 text-xs text-zinc-500">
                            <input type="checkbox" name="featured" />
                            Feature
                          </label>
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

      <section>
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
          To review ({waiting})
        </h2>

        {queued.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
            Nothing waiting. The next batch arrives tomorrow morning, or press “Find
            candidates now” on <Link href="/admin/sources" className="underline">Sources</Link>.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {queued.map((q) => {
              const era = eraLabel(q.eraYear);
              const ago = listedAgo(q.listedAt, now);
              return (
                <li
                  key={q.id}
                  className="flex flex-col overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800"
                >
                  <a
                    href={q.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="relative block aspect-[4/3] bg-zinc-100 dark:bg-zinc-900"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={q.imageUrl}
                      alt={q.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    {q.abroad && (
                      <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">
                        {q.country ?? "Abroad"}
                      </span>
                    )}
                  </a>
                  <div className="flex flex-1 flex-col p-3">
                    <h3 className="line-clamp-2 text-sm font-semibold">{q.title}</h3>
                    <p className="mt-1 text-xs text-zinc-500">
                      <strong className="text-zinc-700 dark:text-zinc-300">
                        {priceLine(q.priceUsd, q.priceText) ?? "no price"}
                      </strong>{" "}
                      · {sourceLabel(q.source, q.sourceName)}
                      {q.theme && ` · ${q.theme}`}
                      {q.location && ` · ${q.location}`}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {CATEGORY_BY_VALUE.get(q.category)?.label}
                      {era && ` · ${era}`}
                      {ago && ` · listed ${ago}`}
                      {q.sourceImages.length > 0 && ` · ${q.sourceImages.length + 1} photos`}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                      <form action={approveQueueItem} className="flex items-center gap-2">
                        <input type="hidden" name="id" value={q.id} />
                        <VoiceSelect />
                        <button className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500">
                          Approve
                        </button>
                      </form>
                      <form action={skipQueueItem}>
                        <input type="hidden" name="id" value={q.id} />
                        <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                          Skip
                        </button>
                      </form>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {pages > 1 && (
          <nav className="mt-6 flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link href={`/admin/queue?page=${page - 1}`} className="hover:underline">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-zinc-500">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Link href={`/admin/queue?page=${page + 1}`} className="hover:underline">
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
