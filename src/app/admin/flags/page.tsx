import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import {
  PAGE_SIZE,
  Empty,
  FlagList,
  Pager,
  SubPageHeader,
  openFlags,
  pageNumber,
} from "@/components/admin/ModerationLists";

export const metadata: Metadata = { title: "Open flags — NotNew" };

export default async function FlagsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaff();
  const page = pageNumber((await searchParams).page);
  const [flags, total] = await Promise.all([
    openFlags(PAGE_SIZE, (page - 1) * PAGE_SIZE),
    prisma.flag.count({ where: { status: "OPEN" } }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader title="Open flags" subtitle={`${total} open, oldest first.`} />
      {flags.length === 0 ? <Empty>No open flags.</Empty> : <FlagList flags={flags} />}
      <Pager page={page} total={total} href={(n) => `/admin/flags?page=${n}`} />
    </main>
  );
}
