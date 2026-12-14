import { getPriceBands } from "@/lib/price-bands";
import { getRates, getViewer } from "@/lib/fx";
import { convert, formatMoney } from "@/lib/money";

/**
 * ↑ or ↓ beside a price when it sits well above or below similar finds.
 * Nothing when there are too few similar finds to say.
 */
export async function PriceArrow({ findId, detail = false }: { findId: string; detail?: boolean }) {
  const band = (await getPriceBands()).get(findId);
  if (!band) return null;
  const [viewer, rates] = await Promise.all([getViewer(), getRates()]);
  const mine = convert(band.typical, "USD", viewer.currency, rates);
  const typical =
    mine == null
      ? formatMoney(band.typical, "USD", viewer.locale)
      : formatMoney(mine, viewer.currency, viewer.locale);
  const high = band.dir === "high";
  const why = `${high ? "Priced above" : "Priced below"} similar finds: typical ${typical} across ${band.n} other ${band.group} finds`;
  const arrow = (
    <span
      title={why}
      aria-label={why}
      className={`font-bold ${high ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}
    >
      {high ? "↑" : "↓"}
    </span>
  );
  if (!detail) return <> {arrow}</>;
  return (
    <p className="mb-2 text-sm text-zinc-500">
      {arrow} {why}
    </p>
  );
}
