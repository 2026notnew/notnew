import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import { approveComment, deleteComment } from "@/lib/actions";
import { ConfirmButton } from "@/components/ConfirmButton";

export const metadata: Metadata = { title: "Comments — NotNew" };

const include = {
  user: { select: { username: true, status: true, _count: { select: { comments: true } } } },
  find: { select: { id: true, title: true } },
  parent: { select: { body: true, user: { select: { username: true } } } },
} as const;

export default async function AdminCommentsPage() {
  await requireStaff();
  const [waiting, recent] = await Promise.all([
    prisma.comment.findMany({ where: { approved: false }, orderBy: { createdAt: "asc" }, include }),
    prisma.comment.findMany({ where: { approved: true }, orderBy: { createdAt: "desc" }, take: 50, include }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-8">
        <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
          ← Moderation
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight">Comments</h1>
        <p className="mt-1 text-sm text-zinc-500">
          A user&apos;s first comment waits here; once one is approved, their later comments post straight away.
        </p>
      </header>

      <section className="mb-12">
        <h2 className="mb-3 text-lg font-bold">Waiting for approval ({waiting.length})</h2>
        {waiting.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 py-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
            Nothing waiting.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {waiting.map((c) => (
              <CommentRow key={c.id} c={c} waiting />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold">Recently posted</h2>
        <ul className="flex flex-col gap-3">
          {recent.map((c) => (
            <CommentRow key={c.id} c={c} />
          ))}
        </ul>
      </section>
    </main>
  );
}

type Row = Awaited<ReturnType<typeof prisma.comment.findMany<{ include: typeof include }>>>[number];

function CommentRow({ c, waiting = false }: { c: Row; waiting?: boolean }) {
  return (
    <li className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-500">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{c.user.username}</span>
        {c.user.status !== "ACTIVE" && <span className="text-red-600">{c.user.status.toLowerCase()}</span>}
        <span>on</span>
        <Link href={`/finds/${c.find.id}`} className="underline">
          {c.find.title}
        </Link>
        <span>· {c.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
      </div>
      {c.parent && (
        <p className="mb-1 border-l-2 border-zinc-300 pl-2 text-xs text-zinc-500 dark:border-zinc-700">
          replying to {c.parent.user.username}: {c.parent.body.slice(0, 140)}
        </p>
      )}
      <p className="whitespace-pre-wrap text-sm">{c.body}</p>
      <div className="mt-3 flex gap-2">
        {waiting && (
          <form action={approveComment}>
            <input type="hidden" name="commentId" value={c.id} />
            <button className="rounded-md bg-green-700 px-3 py-1 text-sm font-semibold text-white hover:bg-green-600">
              Approve
            </button>
          </form>
        )}
        <form action={deleteComment}>
          <input type="hidden" name="commentId" value={c.id} />
          <ConfirmButton
            message="Delete this comment and any replies to it? This cannot be undone."
            className="rounded-md border border-red-300 px-3 py-1 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          >
            Delete
          </ConfirmButton>
        </form>
      </div>
    </li>
  );
}
