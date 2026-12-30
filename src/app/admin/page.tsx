import Link from "next/link";
import type { Metadata } from "next";
import { SUGGEST } from "@/lib/children";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import {
  OVERVIEW_LIMIT,
  Empty,
  FlagList,
  PendingList,
  openFlags,
  pendingFinds,
} from "@/components/admin/ModerationLists";
import { HeldList, HeldSummary, heldCounts, heldItems, heldWhere } from "@/components/admin/HeldList";

export const metadata: Metadata = { title: "Moderation — NotNew" };

function SeeAll({ href, total, shown }: { href: string; total: number; shown: number }) {
  if (total <= shown) return null;
  return (
    <Link
      href={href}
      className="mt-4 block rounded-lg border border-zinc-200 py-3 text-center text-sm font-semibold hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
    >
      See all {total} →
    </Link>
  );
}

export default async function AdminPage() {
  const staff = await requireStaff();

  const isAdmin = staff.role === "ADMIN";
  const [held, heldCount, heldBy, pending, pendingCount, flags, flagCount, publishedCount, suggestions, userSuggestions, waitingComments, waitingFeedback] =
    await Promise.all([
      isAdmin ? heldItems(OVERVIEW_LIMIT) : Promise.resolve([]),
      isAdmin ? prisma.queueItem.count({ where: heldWhere }) : Promise.resolve(0),
      isAdmin ? heldCounts() : Promise.resolve([]),
      pendingFinds(OVERVIEW_LIMIT),
      prisma.find.count({ where: { status: "PENDING" } }),
      openFlags(OVERVIEW_LIMIT),
      prisma.flag.count({ where: { status: "OPEN" } }),
      prisma.find.count({ where: { status: "APPROVED" } }),
      prisma.categorySuggestion.count({ where: { status: "OPEN", count: { gte: SUGGEST.threshold } } }),
      prisma.userCategorySuggestion.count({ where: { status: "OPEN" } }),
      prisma.comment.count({ where: { approved: false } }),
      prisma.feedback.count({ where: { status: "PENDING" } }),
    ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Moderation</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Signed in as {staff.username} · {staff.role.toLowerCase()}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/admin/categories"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Categories →
          </Link>
          <Link
            href="/admin/comments"
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
              waitingComments
                ? "bg-amber-500 text-black hover:bg-amber-400"
                : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            Comments{waitingComments ? ` (${waitingComments} waiting)` : ""} →
          </Link>
          <Link
            href="/admin/feedback"
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
              waitingFeedback
                ? "bg-amber-500 text-black hover:bg-amber-400"
                : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            Feedback{waitingFeedback ? ` (${waitingFeedback} waiting)` : ""} →
          </Link>
          {staff.role === "ADMIN" && (
          <>
            <Link
              href="/admin/queue"
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black"
            >
              Daily queue →
            </Link>
            <Link
              href="/admin/catalog"
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Catalog →
            </Link>
            <Link
              href="/admin/sources"
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Sources →
            </Link>
            <Link
              href="/admin/users"
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Accounts →
            </Link>
          </>
          )}
        </div>
      </header>

      <nav className="mb-10 flex flex-wrap gap-2 text-sm">
        <Link href="/admin/pending" className="rounded-md border border-zinc-300 px-3 py-1.5 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          All pending ({pendingCount}) →
        </Link>
        <Link href="/admin/flags" className="rounded-md border border-zinc-300 px-3 py-1.5 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          All open flags ({flagCount}) →
        </Link>
        <Link href="/admin/messages" className="rounded-md border border-zinc-300 px-3 py-1.5 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          Held messages →
        </Link>
        <Link href="/admin/published" className="rounded-md border border-zinc-300 px-3 py-1.5 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          Published ({publishedCount}) →
        </Link>
      </nav>

      {isAdmin && heldCount > 0 && (
        <section id="held" className="mb-12">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
            Held for review ({heldCount}){heldCount > held.length && ` · first ${held.length}`}
          </h2>
          <HeldSummary counts={heldBy} />
          <HeldList items={held} />
          <SeeAll href="/admin/held" total={heldCount} shown={held.length} />
        </section>
      )}

      <section className="mb-12">
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
          Pending submissions ({pendingCount}){pendingCount > pending.length && ` · oldest ${pending.length}`}
        </h2>
        {pending.length === 0 ? (
          <Empty>Queue is clear. Nothing waiting for review.</Empty>
        ) : (
          <PendingList finds={pending} />
        )}
        <SeeAll href="/admin/pending" total={pendingCount} shown={pending.length} />
      </section>

      {suggestions + userSuggestions > 0 && (
        <p className="mb-8 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm dark:border-green-900 dark:bg-green-950">
          {suggestions > 0 && `${suggestions} suggested ${suggestions === 1 ? "category" : "categories"} from the importer`}
          {suggestions > 0 && userSuggestions > 0 && " and "}
          {userSuggestions > 0 && `${userSuggestions} category ${userSuggestions === 1 ? "suggestion" : "suggestions"} from users`}{" "}
          waiting on{" "}
          <Link href="/admin/categories" className="font-semibold underline">
            Categories
          </Link>
          .
        </p>
      )}

      <section>
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500">
          Open flags ({flagCount}){flagCount > flags.length && ` · oldest ${flags.length}`}
        </h2>
        {flags.length === 0 ? <Empty>No open flags.</Empty> : <FlagList flags={flags} />}
        <SeeAll href="/admin/flags" total={flagCount} shown={flags.length} />
      </section>
    </main>
  );
}
