"use client";

import { useActionState, useRef } from "react";
import { sendMessage, type SendState } from "@/lib/message-actions";

/**
 * One box for both: with `findId` it starts the buyer's thread about a listing (and moves to
 * it); with `conversationId` it replies in a thread.
 */
export function MessageForm({
  findId,
  conversationId,
  placeholder,
  button = "Send",
}: {
  findId?: string;
  conversationId?: string;
  placeholder?: string;
  button?: string;
}) {
  const [state, action, pending] = useActionState<SendState, FormData>(async (prev, fd) => {
    const r = await sendMessage(prev, fd);
    if (r?.ok) ref.current?.reset();
    return r;
  }, null);
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      {findId && <input type="hidden" name="findId" value={findId} />}
      {conversationId && <input type="hidden" name="conversationId" value={conversationId} />}
      {state?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{state.error}</p>}
      <textarea
        name="body"
        required
        rows={3}
        maxLength={2000}
        placeholder={placeholder}
        className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:focus:border-zinc-100"
      />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          {pending ? "Sending…" : button}
        </button>
        <p className="text-xs text-zinc-500">Never send money to someone you can&apos;t check. The site doesn&apos;t handle payment.</p>
      </div>
    </form>
  );
}
