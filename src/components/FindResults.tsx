import { FindCard } from "@/components/FindCard";
import { FindRow } from "@/components/FindRow";
import type { FindCardData } from "@/lib/queries";
import type { FindView } from "@/lib/browse";

/** A page's finds as tiles or rows, per the viewer's choice. */
export function FindResults({
  finds,
  view,
  gridClassName,
  saved,
  away,
}: {
  finds: FindCardData[];
  view: FindView;
  gridClassName: string;
  saved?: Set<string>; // signed in: their watchlist; undefined hides the save button
  away?: (id: string) => string | null;
}) {
  if (view === "list") {
    return (
      <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {finds.map((f) => (
          <FindRow key={f.id} find={f} away={away?.(f.id) ?? null} saved={saved?.has(f.id)} />
        ))}
      </ul>
    );
  }
  return (
    <div className={gridClassName}>
      {finds.map((f) => (
        <FindCard key={f.id} find={f} away={away?.(f.id) ?? null} saved={saved?.has(f.id)} />
      ))}
    </div>
  );
}
