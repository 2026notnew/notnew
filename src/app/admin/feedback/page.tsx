import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin";
import { approveFeedback, denyFeedback, reopenFeedback } from "@/lib/feedback-actions";

export const metadata: Metadata = { title: "Feedback — NotNew" };

const include = { user: { select: { username: true } } } as const;

export default async function AdminFeedbackPage() {
  await requireStaff();
  const [pending, approved, closed] = await Promise.all([
    prisma.feedback.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, include }),
    prisma.feedback.findMany({ where: { status: "APPROVED" }, orderBy: { reviewedAt: "asc" }, include }),
    prisma.feedback.findMany({
      where: { status: { in: ["DENIED", "DONE"] } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include,
    }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-8">
        <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
          ← Moderation
        </Link>
        <h1 className="mt-1 text-3xl font-black tracking-tight">Feedback</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Approved suggestions become Claude&apos;s to-do list (<code>scripts/feedback.ts</code>, or{" "}
          <Link href="/admin/feedback/approved.json" className="underline">
            approved.json
          </Link>
          ). A note on approve tells Claude what to do with it.
        </p>
      </header>

      <Section title={`Waiting for review (${pending.length})`} empty="Nothing waiting.">
        {pending.map((f) => (
          <Row key={f.id} f={f}>
            <form action={approveFeedback} className="flex flex-1 flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={f.id} />
              <input
                name="note"
                placeholder="Note for Claude (optional)"
                className="min-w-[12rem] flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button className="rounded-md bg-green-700 px-3 py-1 text-sm font-semibold text-white hover:bg-green-600">
                Approve
              </button>
            </form>
            <form action={denyFeedback}>
              <input type="hidden" name="id" value={f.id} />
              <button className="rounded-md border border-zinc-300 px-3 py-1 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Deny
              </button>
            </form>
          </Row>
        ))}
      </Section>

      <Section title={`Approved, for Claude (${approved.length})`} empty="No approved suggestions waiting on Claude.">
        {approved.map((f) => (
          <Row key={f.id} f={f}>
            <Reopen id={f.id} />
          </Row>
        ))}
      </Section>

      <Section title="Recently closed" empty="Nothing closed yet.">
        {closed.map((f) => (
          <Row key={f.id} f={f}>
            <Reopen id={f.id} />
          </Row>
        ))}
      </Section>
    </main>
  );
}

function Section({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="mb-12">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      {children.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 py-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
          {empty}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">{children}</ul>
      )}
    </section>
  );
}

type Row = Awaited<ReturnType<typeof prisma.feedback.findMany<{ include: typeof include }>>>[number];

function Row({ f, children }: { f: Row; children: React.ReactNode }) {
  return (
    <li className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-500">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{f.user?.username ?? "anonymous"}</span>
        {f.page && <span>on {f.page}</span>}
        <span>· {f.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
        {f.status !== "PENDING" && f.status !== "APPROVED" && (
          <span className="rounded bg-zinc-100 px-1.5 text-xs font-semibold dark:bg-zinc-800">{f.status.toLowerCase()}</span>
        )}
      </div>
      <p className="whitespace-pre-wrap text-sm">{f.body}</p>
      {f.note && <p className="mt-1 border-l-2 border-zinc-300 pl-2 text-xs text-zinc-500 dark:border-zinc-700">{f.note}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );
}

function Reopen({ id }: { id: string }) {
  return (
    <form action={reopenFeedback}>
      <input type="hidden" name="id" value={id} />
      <button className="text-xs text-zinc-500 hover:underline">Back to review</button>
    </form>
  );
}
