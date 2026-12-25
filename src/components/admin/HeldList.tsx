import { prisma } from "@/lib/prisma";
import { releaseHeld, rejectHeld } from "@/lib/held-actions";
import { holdLabel, holdWords } from "@/lib/hold-words";
import { SOURCE_LABELS } from "@/lib/categories";

/** Queue items a moderation rule is holding: not in the daily queue, waiting here. */
export const heldWhere = { status: "QUEUED" as const, ruleId: { not: null } };

export function heldItems(take: number, skip = 0) {
  return prisma.queueItem.findMany({
    where: heldWhere,
    orderBy: [{ ruleId: "asc" }, { queuedAt: "desc" }],
    take,
    skip,
    select: { id: true, title: true, url: true, imageUrl: true, sourceName: true, source: true, priceUsd: true, ruleId: true, holdReason: true },
  });
}

/** How many are held, by rule: "P3 · 144". */
export async function heldCounts() {
  const rows = await prisma.queueItem.groupBy({ by: ["ruleId", "holdReason"], where: heldWhere, _count: true });
  const byRule = new Map<string, { reason: string; n: number }>();
  for (const r of rows) {
    const had = byRule.get(r.ruleId!);
    byRule.set(r.ruleId!, { reason: had?.reason ?? r.holdReason ?? r.ruleId!, n: (had?.n ?? 0) + r._count });
  }
  return [...byRule].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true })).map(([id, v]) => ({ id, ...v }));
}

type Held = Awaited<ReturnType<typeof heldItems>>[number];

const btn = "rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";

export function HeldSummary({ counts }: { counts: { id: string; reason: string; n: number }[] }) {
  return (
    <ul className="mb-4 flex flex-col gap-1 text-sm">
      {counts.map((c) => (
        <li key={c.id}>
          <strong>{c.n}</strong> · {holdLabel(c.reason)} <span className="text-zinc-500">— {holdWords(c.reason).words}</span>
        </li>
      ))}
    </ul>
  );
}

export function HeldList({ items }: { items: Held[] }) {
  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {items.map((q) => (
        <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
          <a href={q.url} target="_blank" rel="noopener noreferrer nofollow" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={q.imageUrl} alt="" loading="lazy" className="h-12 w-12 rounded object-cover" />
          </a>
          <div className="min-w-0 flex-1">
            <a href={q.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-sm font-medium hover:underline" title={q.title}>
              {q.title}
            </a>
            <p className="truncate text-xs text-zinc-500">
              {q.source === "OTHER" || q.source === "FORUMS" ? q.sourceName || SOURCE_LABELS[q.source] : SOURCE_LABELS[q.source]}
              {q.priceUsd ? ` · $${Math.round(q.priceUsd).toLocaleString("en-US")}` : ""}
            </p>
            <p className="text-xs text-rose-800 dark:text-rose-300">
              <strong>{holdLabel(q.holdReason ?? q.ruleId ?? "")}</strong> · {holdWords(q.holdReason ?? q.ruleId ?? "").words}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <form action={releaseHeld}>
              <input type="hidden" name="id" value={q.id} />
              <button className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-500" title="It's fine: put it in the daily queue">
                Release to queue
              </button>
            </form>
            <form action={rejectHeld}>
              <input type="hidden" name="id" value={q.id} />
              <button className={btn}>Reject</button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  );
}
