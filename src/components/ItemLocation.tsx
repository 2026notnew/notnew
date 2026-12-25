import { getViewer } from "@/lib/fx";
import { itemPlace, shortCountryName } from "@/lib/country";

/** Thumbnail badge: where the item is, for every item with a known place. */
export async function LocationBadge({ find }: { find: { country: string | null; location: string | null } }) {
  const viewer = await getViewer();
  const p = itemPlace(find, viewer.country);
  if (!p) return null;
  return (
    <span
      title={`Located in ${p.full}`}
      className={`absolute bottom-2 left-2 max-w-[75%] truncate rounded px-1.5 py-0.5 text-xs font-semibold shadow-sm ${
        p.abroad
          ? "bg-white/95 text-zinc-900 dark:bg-zinc-900/95 dark:text-zinc-100"
          : "bg-white/80 text-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-300"
      }`}
    >
      {p.flag && <span aria-hidden>{p.flag} </span>}
      {p.short}
    </span>
  );
}

/** Find page: a plain sentence saying where it is, and a nudge when that's abroad. */
export async function LocationLine({ find }: { find: { country: string | null; location: string | null } }) {
  const viewer = await getViewer();
  const p = itemPlace(find, viewer.country);
  if (!p) {
    return <p className="mb-2 text-sm text-zinc-500">📍 Location not stated: check the listing before you buy.</p>;
  }
  return (
    <p className="mb-2 text-sm">
      <span className="font-semibold">
        📍 Located in {p.full}
        {p.flag && <span aria-hidden> {p.flag}</span>}
      </span>
      {p.abroad && (
        <span className="text-zinc-500">
          {" "}· outside your country ({shortCountryName(viewer.country)}), so ask the seller about shipping and import duties.
        </span>
      )}
    </p>
  );
}

/** List rows: the flag and short place, inline. */
export async function ItemPlace({ find }: { find: { country: string | null; location: string | null } }) {
  const viewer = await getViewer();
  const p = itemPlace(find, viewer.country);
  if (!p) return null;
  return (
    <span title={`Located in ${p.full}`} className={p.abroad ? "font-semibold text-zinc-700 dark:text-zinc-300" : ""}>
      {p.flag && <span aria-hidden>{p.flag} </span>}
      {p.short}
    </span>
  );
}
