import type { Metadata } from "next";
import { requireStaff } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { deleteHeldMessage, releaseMessage } from "@/lib/message-actions";
import { Empty, SubPageHeader } from "@/components/admin/ModerationLists";

export const metadata: Metadata = { title: "Held messages — NotNew" };
export const dynamic = "force-dynamic";

const btn = "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";

export default async function HeldMessagesPage() {
  await requireStaff();
  const held = await prisma.message.findMany({
    where: { heldReason: { not: null } },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      body: true,
      heldReason: true,
      createdAt: true,
      sender: { select: { username: true } },
      conversation: { select: { find: { select: { title: true } }, buyerId: true, sellerId: true } },
    },
  });
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <SubPageHeader title="Held messages" subtitle="Messages between members that tripped a message guard (links, scam phrases). The other person can't see them until you release one." />
      {held.length === 0 ? (
        <Empty>No messages are held.</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {held.map((m) => (
            <li key={m.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <p className="text-sm text-zinc-500">
                <strong className="text-zinc-900 dark:text-zinc-100">{m.sender.username}</strong> about {m.conversation.find.title} ·{" "}
                <span className="rounded bg-amber-100 px-1 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{m.heldReason}</span>
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm">{m.body}</p>
              <div className="mt-3 flex gap-2">
                <form action={releaseMessage}>
                  <input type="hidden" name="id" value={m.id} />
                  <button className={btn}>Release</button>
                </form>
                <form action={deleteHeldMessage}>
                  <input type="hidden" name="id" value={m.id} />
                  <button className={btn}>Delete</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
