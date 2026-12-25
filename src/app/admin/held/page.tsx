import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { Empty, PAGE_SIZE, Pager, SubPageHeader, pageNumber } from "@/components/admin/ModerationLists";
import { HeldList, HeldSummary, heldCounts, heldItems, heldWhere } from "@/components/admin/HeldList";

export const metadata: Metadata = { title: "Held for review — NotNew" };

export default async function HeldPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireAdmin();
  const page = pageNumber((await searchParams).page);
  const [items, total, counts] = await Promise.all([heldItems(PAGE_SIZE, (page - 1) * PAGE_SIZE), prisma.queueItem.count({ where: heldWhere }), heldCounts()]);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader title="Held for review" subtitle={`${total} held by a moderation rule. They are not in the daily queue until released.`} />
      <HeldSummary counts={counts} />
      {items.length === 0 ? <Empty>Nothing is held.</Empty> : <HeldList items={items} />}
      <Pager page={page} total={total} href={(n) => `/admin/held?page=${n}`} />
    </main>
  );
}
