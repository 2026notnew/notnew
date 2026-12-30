import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { markRead, threadFor } from "@/lib/messaging/queries";
import { blockConversation, reportConversation, unblockConversation } from "@/lib/message-actions";
import { MessageForm } from "@/components/MessageForm";
import { ConfirmButton } from "@/components/ConfirmButton";
import { findHrefs } from "@/lib/categories-db";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `Conversation — ${SITE_NAME}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const small = "text-xs text-zinc-500 underline-offset-2 hover:underline";

export default async function ThreadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ held?: string; reported?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user) notFound();
  const t = await threadFor(user.id, id);
  if (!t) notFound();
  await markRead(user.id, id);
  const other = t.buyerId === user.id ? t.seller.username : t.buyer.username;
  const href = await findHrefs();
  const closedByMe = t.blockedById === user.id;

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <p className="mb-2 text-sm">
        <Link href="/account/messages" className="text-zinc-500 hover:underline">← Messages</Link>
      </p>
      <h1 className="text-2xl font-black tracking-tight">{other}</h1>
      <p className="mb-6 text-sm text-zinc-500">
        About{" "}
        {t.find.status === "APPROVED" ? (
          <Link href={href({ id: t.find.id, title: t.find.title, category: t.find.category })} className="font-medium underline">{t.find.title}</Link>
        ) : (
          t.find.title
        )}
      </p>

      {sp.held && <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">Your message is waiting for a quick check before {other} sees it.</p>}
      {sp.reported && <p className="mb-4 rounded-md bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-900">Thanks. We&apos;ve reported this to a moderator and closed the conversation.</p>}

      <ul className="flex flex-col gap-3">
        {t.messages.map((m) => {
          const mine = m.senderId === user.id;
          return (
            <li key={m.id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${mine ? "self-end bg-zinc-900 text-white dark:bg-white dark:text-black" : "self-start bg-zinc-100 dark:bg-zinc-900"}`}>
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className={`mt-1 text-xs ${mine ? "opacity-70" : "text-zinc-500"}`}>
                {m.createdAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                {m.heldReason && " · waiting for review"}
                {m.via === "EMAIL" && " · by email"}
              </p>
            </li>
          );
        })}
      </ul>

      <div className="mt-6">
        {t.blockedById ? (
          <p className="text-sm text-zinc-500">
            This conversation is closed.
            {closedByMe && (
              <form action={unblockConversation} className="mt-2 inline">
                <input type="hidden" name="id" value={t.id} />
                <button className="ml-2 underline">Reopen it</button>
              </form>
            )}
          </p>
        ) : (
          <>
            <MessageForm conversationId={t.id} placeholder={`Write to ${other}…`} />
            <div className="mt-3 flex gap-4">
              <form action={blockConversation}>
                <input type="hidden" name="id" value={t.id} />
                <ConfirmButton message={`Close this conversation? Neither of you can send more.`} className={small}>Close conversation</ConfirmButton>
              </form>
              <form action={reportConversation}>
                <input type="hidden" name="id" value={t.id} />
                <ConfirmButton message="Report this to a moderator as a possible scam? It also closes the conversation." className={small}>Report as a scam</ConfirmButton>
              </form>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
