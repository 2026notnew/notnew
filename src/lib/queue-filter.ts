import type { Prisma, SourceSite } from "@prisma/client";
import { SOURCE_LABELS, descendantKeys } from "@/lib/categories";

/** The queue's filters, as they travel in the URL and to the bulk actions. */
export type QueueFilter = {
  origin?: "human" | "automated";
  source?: string; // "EBAY", or "OTHER:Shop name" for shops under OTHER/FORUMS
  category?: string; // a category key; its children count too
  country?: string; // ISO code, or "none" for unknown
  min?: number; // USD
  max?: number;
  feat?: "yes" | "no"; // the finder suggested featuring it
  rule?: string; // "held" for any review hold, else a rule id from config/moderation-rules.json
};

const num = (v: unknown) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined);

/** From searchParams or a client's object: anything unknown is dropped. */
export function parseQueueFilter(raw: Record<string, unknown>): QueueFilter {
  const f: QueueFilter = {};
  if (raw.origin === "human" || raw.origin === "automated") f.origin = raw.origin;
  if (raw.feat === "yes" || raw.feat === "no") f.feat = raw.feat;
  f.source = str(raw.source);
  f.category = str(raw.category);
  f.country = str(raw.country);
  f.rule = str(raw.rule);
  f.min = num(raw.min);
  f.max = num(raw.max);
  for (const k of Object.keys(f) as (keyof QueueFilter)[]) if (f[k] === undefined) delete f[k];
  return f;
}

export function hasFilters(f: QueueFilter): boolean {
  return Object.keys(f).some((k) => k !== "origin");
}

export function queueFilterQuery(f: QueueFilter, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `/admin/queue?${s}` : "/admin/queue";
}

/** Waiting items matching the filter. `categories` is the tree, for children. */
export function queueWhere(
  f: QueueFilter,
  categories: { key: string; parentKey: string | null }[],
): Prisma.QueueItemWhereInput {
  const where: Prisma.QueueItemWhereInput = { status: "QUEUED" };
  if (f.origin) where.origin = f.origin === "human" ? "HUMAN" : "AUTOMATED";
  if (f.source) {
    const [site, ...name] = f.source.split(":");
    // An unknown site matches nothing rather than erroring.
    where.source = site in SOURCE_LABELS ? (site as SourceSite) : { in: [] };
    if (name.length) where.sourceName = name.join(":") || null;
  }
  if (f.category) where.category = { in: descendantKeys(categories, f.category) };
  if (f.country) where.country = f.country === "none" ? null : f.country;
  if (f.min !== undefined || f.max !== undefined) where.priceUsd = { gte: f.min, lte: f.max };
  if (f.feat) where.suggestedFeatured = f.feat === "yes";
  if (f.rule) where.ruleId = f.rule === "held" ? { not: null } : f.rule;
  return where;
}

/**
 * List-view column sorts, as `sort` and `dir` in the URL. Kept apart from the
 * filter: bulk actions act on what matches, whatever the order.
 */
export const QUEUE_SORTS = {
  feat: { label: "Suggested", dir: "desc" },
  title: { label: "Title", dir: "asc" },
  price: { label: "Price", dir: "asc" },
  source: { label: "Source", dir: "asc" },
  category: { label: "Category", dir: "asc" },
  country: { label: "Country", dir: "asc" },
  added: { label: "Added", dir: "desc" },
} as const satisfies Record<string, { label: string; dir: "asc" | "desc" }>;
export type QueueSortKey = keyof typeof QUEUE_SORTS;
export type QueueSort = { by: QueueSortKey; dir: "asc" | "desc" };

/** Null means the default order: people's submissions, then newest batch, best first. */
export function parseQueueSort(raw: Record<string, unknown>): QueueSort | null {
  const by = typeof raw.sort === "string" && raw.sort in QUEUE_SORTS ? (raw.sort as QueueSortKey) : null;
  if (!by) return null;
  return { by, dir: raw.dir === "asc" || raw.dir === "desc" ? raw.dir : QUEUE_SORTS[by].dir };
}

export function queueOrderBy(s: QueueSort | null): Prisma.QueueItemOrderByWithRelationInput[] {
  const tail: Prisma.QueueItemOrderByWithRelationInput[] = [{ queuedAt: "desc" }, { score: "desc" }, { id: "asc" }];
  if (!s) return [{ origin: "asc" }, ...tail];
  const nl = { sort: s.dir, nulls: "last" } as const;
  const head: Record<QueueSortKey, Prisma.QueueItemOrderByWithRelationInput[]> = {
    // Within the suggested ones, newest batch first.
    feat: [{ suggestedFeatured: s.dir }],
    title: [{ title: s.dir }],
    price: [{ priceUsd: nl }],
    source: [{ source: s.dir }, { sourceName: nl }],
    // The page sorts categories by their names itself (queueIdsByCategory); this is the fallback.
    category: [{ category: s.dir }],
    country: [{ country: nl }],
    added: [{ queuedAt: nl }],
  };
  return [...head[s.by], ...tail];
}

/** The URL a column header links to: same column flips direction, a new one starts at its usual direction. */
export function queueSortHref(f: QueueFilter, current: QueueSort | null, by: QueueSortKey): string {
  const dir = current?.by === by ? (current.dir === "asc" ? "desc" : "asc") : QUEUE_SORTS[by].dir;
  return queueFilterQuery(f, { sort: by, dir });
}
