"use client";

import { useRouter } from "next/navigation";
import { saveCurrency } from "@/lib/pref-actions";

const COOKIE = "nn_currency";

/** Footer currency choice; "Automatic" follows the browser language. */
export function CurrencyPicker({ current, picked, currencies }: { current: string; picked: string | null; currencies: string[] }) {
  const router = useRouter();
  async function choose(value: string) {
    document.cookie = value
      ? `${COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`
      : `${COOKIE}=; path=/; max-age=0; samesite=lax`;
    await saveCurrency(value); // signed in: the account follows; signed out: nothing
    router.refresh();
  }
  return (
    <label className="flex items-center gap-2">
      <span>Prices in</span>
      <select
        aria-label="Currency"
        value={picked ?? ""}
        onChange={(e) => choose(e.target.value)}
        className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
      >
        <option value="">Automatic ({current})</option>
        {currencies.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}
