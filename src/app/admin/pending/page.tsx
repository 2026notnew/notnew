import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import {
  PAGE_SIZE,
  Empty,
  PendingList,
  PendingRows,
  PendingToolbar,
  type PendingView,
  Pager,
  SubPageHeader,
  pageNumber,
  pendingFinds,
} from "@/components/admin/ModerationLists";

export const metadata: Metadata = { title: "Pending submissions — NotNew" };

export default async function PendingPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; view?: string }>;
}) {
  await requireStaff();
  const params = await searchParams;
  const page = pageNumber(params.page);
  const view: PendingView = params.view === "list" ? "list" : "card";
  const viewQs = (v: PendingView) => (v === "list" ? "&view=list" : "");
  const [finds, total] = await Promise.all([
    pendingFinds(PAGE_SIZE, (page - 1) * PAGE_SIZE),
    prisma.find.count({ where: { status: "PENDING" } }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader title="Pending submissions" subtitle={`${total} waiting, oldest first.`} />
      <PendingToolbar finds={finds} view={view} href={(v) => `/admin/pending?page=${page}${viewQs(v)}`} />
      {finds.length === 0 ? (
        <Empty>Queue is clear. Nothing waiting for review.</Empty>
      ) : view === "list" ? (
        <PendingRows finds={finds} />
      ) : (
        <PendingList finds={finds} />
      )}
      <Pager page={page} total={total} href={(n) => `/admin/pending?page=${n}${viewQs(view)}`} />
    </main>
  );
}
