import { getRates, getViewer } from "@/lib/fx";
import { convert, formatMoney } from "@/lib/money";
import { shownDrop } from "@/lib/price-history";

/** "was $450" after a price that dropped in the last 30 days; nothing otherwise. */
export async function PriceWas({ find, className = "text-xs" }: { find: { price: number | null; priceWas: number | null; priceDroppedAt: Date | null }; className?: string }) {
  const was = shownDrop(find);
  if (was == null) return null;
  const [viewer, rates] = await Promise.all([getViewer(), getRates()]);
  const mine = convert(was, "USD", viewer.currency, rates);
  const text = mine == null ? formatMoney(was, "USD", viewer.locale) : formatMoney(mine, viewer.currency, viewer.locale);
  const when = find.priceDroppedAt!.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <span className={`${className} whitespace-nowrap font-medium text-emerald-700 dark:text-emerald-400`} title={`Price dropped on ${when}`}>
      {" "}was <s>{text}</s>
    </span>
  );
}
