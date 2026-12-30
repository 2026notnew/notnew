"use client";

import { useActionState } from "react";
import { ListingFields, type ListingDefaults } from "@/components/ListingFields";
import { updateListing, type ListingState } from "@/lib/listing-actions";
import type { CategoryOption } from "@/lib/categories";

export function EditListingForm({ id, initial, categories, favorites }: { id: string; initial: ListingDefaults; categories: CategoryOption[]; favorites: string[] }) {
  const [state, action, pending] = useActionState<ListingState, FormData>(updateListing, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      {state?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{state.error}</p>}
      <ListingFields categories={categories} favorites={favorites} initial={initial} />
      <button
        type="submit"
        disabled={pending}
        className="mt-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        {pending ? "Saving…" : "Save changes"}
      </button>
      <p className="text-xs text-zinc-500">
        Changing the title, description, category or photos of a live listing sends it back to a curator before the change shows. Price, offers,
        condition, place and delivery update straight away.
      </p>
    </form>
  );
}
