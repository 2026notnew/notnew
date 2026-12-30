import Link from "next/link";
import { categoryHrefs, findHrefs } from "@/lib/categories-db";
import { sourceLabel } from "@/lib/categories";
import { isPhotoUrl } from "@/lib/photos";
import { effectiveAvailability } from "@/lib/availability";
import type { FindCardData } from "@/lib/queries";
import { CoverImage } from "@/components/CoverImage";
import { kindFromHref } from "@/lib/placeholder-kind";
import { Price } from "@/components/Price";
import { PriceArrow } from "@/components/PriceArrow";
import { PriceWas } from "@/components/PriceWas";
import { LocationBadge } from "@/components/ItemLocation";
import { childLabel } from "@/lib/children";
import { SaveFindButton } from "@/components/SaveFindButton";
import { ConditionBadge } from "@/components/ConditionBadge";
import { MEMBER_BADGE } from "@/lib/member-listing-display";

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export async function FindCard({
  find,
  featured = false,
  excerpt = false,
  away = null,
  saved,
}: {
  find: FindCardData;
  featured?: boolean;
  excerpt?: boolean; // a few lines of the description, for the smaller Featured cards
  away?: string | null; // "12 mi away", on search results near a place
  saved?: boolean; // signed in: on their watchlist or not; undefined hides the button
}) {
  const category = find.categoryRef;
  const catHref = await categoryHrefs();
  const findHref = await findHrefs();
  const cover = [...find.images, ...find.sourceImages].find(isPhotoUrl);
  const avail = effectiveAvailability(find);
  const unavailable = avail !== "AVAILABLE";

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white transition hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950 ${
        featured ? "sm:col-span-2 sm:row-span-2" : ""
      }`}
    >
      <Link href={findHref(find)} className="block">
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100 dark:bg-zinc-900">
          {cover ? (
            <CoverImage src={cover} alt={find.title} dim={unavailable} kind={kindFromHref(findHref(find))} />
          ) : (
            <div className="flex h-full items-center justify-center text-zinc-400">
              <span className="text-sm">No image</span>
            </div>
          )}
          <LocationBadge find={find} />
          {!find.hasPhoto && (
            <span className="absolute right-2 top-2 rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
              No photo · hidden
            </span>
          )}
          {find.kind === "LISTING" && !unavailable && !find.featured && (
            <span className="absolute left-2 top-2 rounded bg-sky-700 px-2 py-0.5 text-xs font-semibold text-white">{MEMBER_BADGE}</span>
          )}
          {find.featured && !unavailable && (
            <span className="absolute left-2 top-2 rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold text-black">
              Staff Pick
            </span>
          )}
          {unavailable && (
            <span className="absolute left-2 top-2 rounded bg-zinc-900/85 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">
              {avail === "SOLD" ? "Too Late" : "No longer available"}
            </span>
          )}
        </div>
      </Link>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          {category && (
            <Link
              href={catHref(category.slug)}
              className="font-medium uppercase tracking-wide hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              {category.label}
            </Link>
          )}
          {find.subcategories.map((s) => (
            <Link key={s} href={catHref(s)} className="font-medium uppercase tracking-wide hover:text-zinc-900 dark:hover:text-zinc-100">
              · {childLabel(s)}
            </Link>
          ))}
          {find.eraTag && <span>· {find.eraTag}</span>}
          <ConditionBadge condition={find.condition} />
          {away && <span className="ml-auto whitespace-nowrap font-semibold text-zinc-700 dark:text-zinc-300">📍 {away}</span>}
          {saved !== undefined && (
            <span className={`text-base ${away ? "" : "ml-auto"}`}>
              <SaveFindButton findId={find.id} saved={saved} />
            </span>
          )}
        </div>

        <Link href={findHref(find)}>
          <h3
            className={`font-semibold leading-snug text-zinc-900 group-hover:underline dark:text-zinc-50 ${
              featured ? "text-xl" : "text-base"
            }`}
          >
            {find.title}
          </h3>
        </Link>

        {(featured || excerpt) && find.description && (
          <p className={`${featured ? "" : "line-clamp-4 "}whitespace-pre-line text-sm text-zinc-600 dark:text-zinc-400`}>
            {find.description}
          </p>
        )}

        <div className="mt-auto flex items-end justify-between pt-2 text-sm">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
            <Price find={find} askedClassName="text-xs font-normal text-zinc-500" />
            <PriceArrow findId={find.id} />
            <PriceWas find={find} />
            {find.kind === "LISTING" && find.bestOffer && <span className="ml-1 text-xs font-normal text-zinc-500">or best offer</span>}
          </span>
          <span className="text-right text-xs text-zinc-500">
            {find.kind === "LISTING" ? `${MEMBER_BADGE} on` : `Seen on ${sourceLabel(find.sourceSite, find.sourceName, find.url)} on`}{" "}
            {formatDate(find.createdAt)}
          </span>
        </div>
      </div>
    </article>
  );
}
