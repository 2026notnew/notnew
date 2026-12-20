import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import {
  PAGE_SIZE,
  Empty,
  Pager,
  PublishedList,
  SubPageHeader,
  pageNumber,
  publishedFinds,
  publishedWhere,
} from "@/components/admin/ModerationLists";

export const metadata: Metadata = { title: "Published — NotNew" };

export default async function PublishedPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  await requireStaff();
  const params = await searchParams;
  const page = pageNumber(params.page);
  const q = params.q?.trim() || "";
  const where = publishedWhere(q);
  const [finds, total] = await Promise.all([
    publishedFinds(where, PAGE_SIZE, (page - 1) * PAGE_SIZE),
    prisma.find.count({ where }),
  ]);
  const qs = q ? `&q=${encodeURIComponent(q)}` : "";

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader
        title="Published"
        subtitle={q ? `${total} matching “${q}”, newest first.` : `${total} live, newest first.`}
      />
      <form action="/admin/published" className="mb-6 flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search titles"
          className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          Search
        </button>
      </form>
      {finds.length === 0 ? (
        <Empty>{q ? "No published finds match that search." : "Nothing published yet."}</Empty>
      ) : (
        <PublishedList finds={finds} />
      )}
      <Pager page={page} total={total} href={(n) => `/admin/published?page=${n}${qs}`} />
    </main>
  );
}
