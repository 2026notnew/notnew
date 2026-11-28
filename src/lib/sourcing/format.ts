/** Small pure formatters shared by the queue page and the description writer. */

/** "£350" from 350 and "GBP"; null for dollars or when unknown. */
export function priceText(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return null;
  const code = (currency ?? "USD").toUpperCase();
  if (code === "USD") return null;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${Math.round(amount)} ${code}`;
  }
}

/** "$450", or "$450 (listed as £350)" for a price abroad. */
export function priceLine(
  priceUsd: number | null | undefined,
  listedAs: string | null | undefined,
): string | null {
  if (priceUsd === null || priceUsd === undefined) return listedAs ?? null;
  const usd = `$${Math.round(priceUsd).toLocaleString("en-US")}`;
  return listedAs ? `${usd} (listed as ${listedAs})` : usd;
}

/** "today", "1 day ago", "5 days ago". */
export function listedAgo(listedAt: Date | null | undefined, now: Date): string | null {
  if (!listedAt) return null;
  const days = Math.floor((now.getTime() - listedAt.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Words typed into a form field, one per comma or line. */
export function parseWords(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,\n]/)
        .map((w) => w.trim().toLowerCase().slice(0, 40))
        .filter(Boolean),
    ),
  ].slice(0, 40);
}
