import "server-only";
import { prisma } from "@/lib/prisma";
import { descendantKeys, type CategoryRow } from "@/lib/categories";

/** Items (live finds plus queue items) per category, directly in it and with everything under it. */
export async function categoryCounts(all: CategoryRow[]) {
  const [finds, queue] = await Promise.all([
    prisma.find.groupBy({ by: ["category"], where: { status: { not: "REJECTED" } }, _count: true }),
    prisma.queueItem.groupBy({ by: ["category"], where: { status: { in: ["POOL", "QUEUED"] } }, _count: true }),
  ]);
  const own = new Map<string, number>();
  for (const r of [...finds, ...queue]) own.set(r.category, (own.get(r.category) ?? 0) + r._count);
  const totals = new Map<string, number>();
  for (const c of all) totals.set(c.key, descendantKeys(all, c.key).reduce((s, k) => s + (own.get(k) ?? 0), 0));
  return { own: (key: string) => own.get(key) ?? 0, total: (key: string) => totals.get(key) ?? 0 };
}

/** Comparable form of a label: case, "&"/"and", punctuation and a plural "s" don't count. */
export function normLabel(label: string): string {
  return label.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").replace(/s$/, "");
}

/** Categories whose labels read the same, in groups of two or more (biggest groups first). */
export function nearDuplicates(all: CategoryRow[]): CategoryRow[][] {
  const groups = new Map<string, CategoryRow[]>();
  for (const c of all) {
    const n = normLabel(c.label);
    if (n) groups.set(n, [...(groups.get(n) ?? []), c]);
  }
  return [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length || a[0].label.localeCompare(b[0].label));
}
