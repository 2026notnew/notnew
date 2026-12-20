"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { submitFeedback, type FeedbackState } from "@/lib/feedback-actions";
import { FEEDBACK_MAX } from "@/lib/feedback";

export function FeedbackButton() {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  // Remounting the form after a send clears the textarea and the thank-you.
  const [round, setRound] = useState(0);

  if (pathname.startsWith("/admin")) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="fixed bottom-[calc(1rem+var(--cookie-bar,0px))] right-4 z-40 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        Feedback
      </button>
      <dialog
        ref={dialog}
        onClose={() => setRound((r) => r + 1)}
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-zinc-200 bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
      >
        <FeedbackForm key={round} page={pathname} onDone={() => dialog.current?.close()} />
      </dialog>
    </>
  );
}

function FeedbackForm({ page, onDone }: { page: string; onDone: () => void }) {
  const [state, action, pending] = useActionState<FeedbackState, FormData>(submitFeedback, null);

  useEffect(() => {
    if (!state?.ok) return;
    const t = setTimeout(onDone, 1800);
    return () => clearTimeout(t);
  }, [state, onDone]);

  if (state?.ok) {
    return <p className="p-5 text-sm">Thanks — we read every suggestion.</p>;
  }

  return (
    <form action={action} className="flex flex-col gap-3 p-5">
      <div>
        <h2 className="text-lg font-bold">Suggest something</h2>
        <p className="text-xs text-zinc-500">An idea, a bug, a shop we should watch — anything about the site.</p>
      </div>
      <input type="hidden" name="page" value={page} />
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <textarea
        name="body"
        required
        rows={5}
        maxLength={FEEDBACK_MAX}
        autoFocus
        aria-label="Your suggestion"
        className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
      />
      {state?.error && <p className="text-xs text-red-600">{state.error}</p>}
      <div className="flex items-center justify-end gap-3">
        <button type="button" onClick={onDone} className="text-sm text-zinc-500 hover:underline">
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
