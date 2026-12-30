import Link from "next/link";
import { PhotoPlaceholder, SafeImg } from "@/components/SafeImg";
import { kindFromHref } from "@/lib/placeholder-kind";
import { categoryHrefs, findHrefs } from "@/lib/categories-db";
import { sourceLabel } from "@/lib/categories";
import { isPhotoUrl } from "@/lib/photos";
import { effectiveAvailability } from "@/lib/availability";
import type { FindCardData } from "@/lib/queries";
import { Price } from "@/components/Price";
import { PriceArrow } from "@/components/PriceArrow";
import { PriceWas } from "@/components/PriceWas";
import { ItemPlace } from "@/components/ItemLocation";
import { childLabel } from "@/lib/children";
import { SaveFindButton } from "@/components/SaveFindButton";
import { ConditionBadge } from "@/components/ConditionBadge";

/** One find as a row: for scanning many similar things by price and place, with a photo big enough to judge. */
export async function FindRow({ find, away = null, saved }: { find: FindCardData; away?: string | null; saved?: boolean }) {
  const catHref = await categoryHrefs();
  const findHref = await findHrefs();
  const cover = [...find.images, ...find.sourceImages].find(isPhotoUrl);
  const avail = effectiveAvailability(find);
  const unavailable = avail !== "AVAILABLE";
  const category = find.categoryRef;

  return (
    <li className="flex items-center gap-4 py-3">
      <Link href={findHref(find)} className="shrink-0">
        {cover ? (
          <SafeImg src={cover} alt="" kind={kindFromHref(findHref(find))} loading="lazy" className={`h-24 w-24 rounded-md object-cover sm:h-32 sm:w-32 ${unavailable ? "opacity-50 grayscale" : ""}`} />
        ) : (
          <div className="h-24 w-24 overflow-hidden rounded-md sm:h-32 sm:w-32"><PhotoPlaceholder kind={kindFromHref(findHref(find))} variant="thumb" /></div>
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={findHref(find)} className="line-clamp-2 text-base font-semibold text-zinc-900 hover:underline dark:text-zinc-50" title={find.title}>
          {find.title}
        </Link>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
          {find.featured && !unavailable && <span className="rounded bg-amber-500 px-1 font-semibold text-black">Staff Pick</span>}
          {unavailable && (
            <span className="rounded bg-zinc-900/85 px-1 font-semibold uppercase text-white">{avail === "SOLD" ? "Too Late" : "Gone"}</span>
          )}
          {category && (
            <Link href={catHref(category.slug)} className="uppercase tracking-wide hover:text-zinc-900 dark:hover:text-zinc-100">
              {category.label}
              {find.subcategories.length > 0 && ` · ${find.subcategories.map(childLabel).join(" · ")}`}
            </Link>
          )}
          {find.eraTag && <span>{find.eraTag}</span>}
          <ConditionBadge condition={find.condition} />
          <ItemPlace find={find} />
          <span>{sourceLabel(find.sourceSite, find.sourceName, find.url)}</span>
          {away && <span className="font-semibold text-zinc-700 dark:text-zinc-300">📍 {away}</span>}
        </p>
      </div>
      <span className="shrink-0 text-right text-base font-semibold text-zinc-900 dark:text-zinc-100">
        <Price find={find} askedClassName="block text-xs font-normal text-zinc-500" />
        <PriceArrow findId={find.id} />
        <PriceWas find={find} />
      </span>
      {saved !== undefined && (
        <span className="shrink-0 text-base">
          <SaveFindButton findId={find.id} saved={saved} />
        </span>
      )}
    </li>
  );
}
