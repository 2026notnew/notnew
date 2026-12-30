import type { Metadata } from "next";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { getCurrentUser } from "@/lib/auth";
import { threadsFor } from "@/lib/messaging/queries";
import { isPhotoUrl } from "@/lib/photos";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `Messages — ${SITE_NAME}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function MessagesPage() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="mb-4 text-zinc-600 dark:text-zinc-400">Sign in to see your messages.</p>
        <SignInButton mode="modal">
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-black">Sign in</button>
        </SignInButton>
      </main>
    );
  }
  const threads = await threadsFor(user.id);
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-3xl font-black tracking-tight">Messages</h1>
      {threads.length === 0 ? (
        <p className="text-sm text-zinc-500">No messages yet. When someone writes about one of your listings, or you write to a seller, it shows up here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {threads.map((t) => {
            const other = t.buyerId === user.id ? t.seller.username : t.buyer.username;
            const cover = t.find.images.find(isPhotoUrl);
            const last = t.messages[0];
            return (
              <li key={t.id}>
                <Link href={`/account/messages/${t.id}`} className="flex gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {cover ? <img src={cover} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" /> : <div className="h-14 w-14 shrink-0 rounded-md bg-zinc-100 dark:bg-zinc-900" />}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm">
                      <span className={t.unread ? "font-bold" : "font-semibold"}>{other}</span>
                      <span className="truncate text-zinc-500">about {t.find.title}</span>
                      {t.unread > 0 && <span className="ml-auto rounded-full bg-sky-700 px-2 py-0.5 text-xs font-semibold text-white">{t.unread}</span>}
                    </p>
                    {last && (
                      <p className={`mt-0.5 truncate text-sm ${t.unread ? "text-zinc-900 dark:text-zinc-100" : "text-zinc-500"}`}>
                        {last.senderId === user.id ? "You: " : ""}
                        {last.heldReason && last.senderId !== user.id ? "(waiting for review)" : last.body}
                      </p>
                    )}
                    {t.blockedById && <p className="mt-0.5 text-xs text-zinc-500">Closed</p>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
