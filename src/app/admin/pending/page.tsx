import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import {
  PAGE_SIZE,
  Empty,
  PendingList,
  Pager,
  SubPageHeader,
  pageNumber,
  pendingFinds,
} from "@/components/admin/ModerationLists";

export const metadata: Metadata = { title: "Pending submissions — NotNew" };

export default async function PendingPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaff();
  const page = pageNumber((await searchParams).page);
  const [finds, total] = await Promise.all([
    pendingFinds(PAGE_SIZE, (page - 1) * PAGE_SIZE),
    prisma.find.count({ where: { status: "PENDING" } }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader title="Pending submissions" subtitle={`${total} waiting, oldest first.`} />
      {finds.length === 0 ? <Empty>Queue is clear. Nothing waiting for review.</Empty> : <PendingList finds={finds} />}
      <Pager page={page} total={total} href={(n) => `/admin/pending?page=${n}`} />
    </main>
  );
}
