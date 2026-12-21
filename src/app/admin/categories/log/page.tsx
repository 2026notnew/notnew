import type { Metadata } from "next";
import Link from "next/link";
import { Pager, pageNumber } from "@/components/admin/ModerationLists";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";

export const metadata: Metadata = { title: "Category log — Moderation — NotNew" };

const PER_PAGE = 25;

export default async function CategoryLogPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaff();
  const page = pageNumber((await searchParams).page);
  const [logs, total] = await Promise.all([
    prisma.categoryLog.findMany({ orderBy: { createdAt: "desc" }, take: PER_PAGE, skip: (page - 1) * PER_PAGE }),
    prisma.categoryLog.count(),
  ]);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-6">
        <Link href="/admin/categories" className="text-sm text-zinc-500 hover:underline">
          ← Categories
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight">Category log</h1>
        <p className="mt-1 text-sm text-zinc-500">{total} changes, newest first.</p>
      </header>
      <ul className="text-xs">
        {logs.map((l) => (
          <li key={l.id} className="border-b border-zinc-100 py-1.5 dark:border-zinc-900">
            <span className="tabular-nums text-zinc-400">{l.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span>{" "}
            <span className="font-semibold">{l.actorName}</span> {l.action.toLowerCase().replace(/_/g, " ")}
            {l.categoryKey && <> · {l.categoryKey}</>}{" "}
            <span className="break-all text-zinc-500">{JSON.stringify(l.detail).slice(0, 300)}</span>
          </li>
        ))}
      </ul>
      <Pager page={page} total={total} href={(n) => `/admin/categories/log?page=${n}`} />
    </main>
  );
}
