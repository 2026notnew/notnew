"use client";

import { CategorySelect } from "@/components/CategorySelect";
import { ConditionSelect } from "@/components/ConditionSelect";
import { ListingPhotos } from "@/components/ListingPhotos";
import type { CategoryOption } from "@/lib/categories";
import { DELIVERY_LABELS, DELIVERY_OPTIONS } from "@/lib/listing-form";
import type { ConditionKey } from "@/lib/condition";

export const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:focus:border-zinc-100";

export type ListingDefaults = {
  title: string;
  description: string;
  category: string;
  condition: ConditionKey;
  price: string;
  currency: string;
  bestOffer: boolean;
  location: string;
  delivery: string;
  images: string[];
};

/** The fields of a member's own-item form, for a new listing (blank) or an edit (filled). */
export function ListingFields({
  categories,
  favorites,
  initial,
}: {
  categories: CategoryOption[];
  favorites: string[];
  initial?: ListingDefaults;
}) {
  return (
    <>
      <ListingPhotos initial={initial?.images} />

      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <input name="title" required maxLength={120} defaultValue={initial?.title} placeholder="1962 Gibson ES-335, original case" className={inputClass} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Description
        <textarea
          name="description"
          required
          rows={6}
          defaultValue={initial?.description}
          placeholder="What it is, its history if you know it, its condition, any repairs or flaws. Don't put phone numbers or email addresses here: buyers message you through the site."
          className={inputClass}
        />
      </label>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Category
          <CategorySelect name="category" required options={categories} favorites={favorites} defaultValue={initial?.category} className={inputClass} />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Condition
          <ConditionSelect className={inputClass} unknownLabel="Choose…" defaultValue={initial?.condition} />
        </label>

        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
            Asking price
            <input name="price" type="number" min={0.01} step="any" required defaultValue={initial?.price} placeholder="450" className={inputClass} />
          </label>
          <label className="flex w-24 flex-col gap-1 text-sm font-medium">
            Currency
            <input name="priceCurrency" defaultValue={initial?.currency ?? "USD"} maxLength={3} className={inputClass} />
          </label>
        </div>

        <label className="flex items-end gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" name="bestOffer" defaultChecked={initial?.bestOffer} className="h-4 w-4" />
          Or best offer
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Where is it? (town and region)
          <input name="location" required defaultValue={initial?.location} placeholder="Portland, OR" className={inputClass} />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Pickup or shipping
          <select name="delivery" required defaultValue={initial?.delivery ?? ""} className={inputClass}>
            <option value="" disabled>
              Choose…
            </option>
            {DELIVERY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {DELIVERY_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}
