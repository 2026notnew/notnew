import { getRates, getViewer } from "@/lib/fx";
import { displayPrice, type PriceInput } from "@/lib/money";

/** "$445 (£350)": the viewer's currency, then what the seller asks when that differs. */
export async function Price({
  find,
  empty = "—",
  askedClassName = "font-normal text-zinc-500",
}: {
  find: PriceInput;
  empty?: string;
  askedClassName?: string;
}) {
  const [viewer, rates] = await Promise.all([getViewer(), getRates()]);
  const p = displayPrice(find, viewer, rates);
  if (!p) return <>{empty}</>;
  return (
    <>
      {p.main}
      {p.asked && (
        <span className={askedClassName} title={`Seller asks ${p.asked}; converted at today's rate`}>
          {" "}({p.asked})
        </span>
      )}
    </>
  );
}
