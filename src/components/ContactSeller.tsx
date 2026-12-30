"use client";

import { SignInButton } from "@clerk/nextjs";
import { useState } from "react";
import { MessageForm } from "@/components/MessageForm";

/** "Message the seller" on a member listing: signed out, a sign-in; signed in, a box that opens a thread. */
export function ContactSeller({ findId, signedIn, sellerName }: { findId: string; signedIn: boolean; sellerName: string }) {
  const [open, setOpen] = useState(false);
  if (!signedIn) {
    return (
      <SignInButton mode="modal">
        <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
          Sign in to message the seller
        </button>
      </SignInButton>
    );
  }
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        Message {sellerName}
      </button>
    );
  }
  return (
    <div className="w-full max-w-md rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <MessageForm findId={findId} placeholder={`Hi ${sellerName}, is this still available?`} button="Send message" />
    </div>
  );
}
