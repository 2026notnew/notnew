import { cleanTitle } from "@/lib/title-clean";
import type { Prisma, QueueItem } from "@prisma/client";
import { eraLabel } from "@/lib/sourcing/voices";
import { guessCondition } from "@/lib/condition";

/** A queue item's fields as a new Find. Approve and the bulk actions share it. */
export function findDataFrom(
  item: QueueItem,
  extra: Pick<Prisma.FindUncheckedCreateInput, "description" | "status" | "featured" | "voice" | "submittedBy"> &
    Partial<Pick<Prisma.FindUncheckedCreateInput, "featuredReason" | "featuredAt">>,
): Prisma.FindUncheckedCreateInput {
  return {
    url: item.url,
    title: cleanTitle(item.title),
    category: item.category,
    subcategories: item.subcategories,
    sourceSite: item.source,
    sourceName: item.sourceName,
    country: item.country,
    model: item.model,
    models: item.models,
    sellerText: item.sellerText,
    styles: item.styles,
    theme: item.theme,
    price: item.priceUsd,
    priceAmount: item.priceAmount,
    priceCurrency: item.priceCurrency,
    location: item.location,
    postcode: item.postcode,
    lat: item.lat,
    lng: item.lng,
    placeFrom: item.placeFrom,
    eraTag: eraLabel(item.eraYear),
    // Set when queued; older queue items get a guess from their words now.
    condition: item.condition !== "UNKNOWN" ? item.condition : guessCondition(item.title, item.sellerText),
    images: [],
    sourceImages: [item.imageUrl, ...item.sourceImages],
    externalId: item.externalId,
    expiresAt: item.endsAt,
    listingFormat: item.listingFormat,
    autoIngested: true,
    origin: item.origin,
    // The importer's cross-lists (e.g. a Rolex ad also shown under Wristwatches > Rolex).
    ...(item.alsoIn.length
      ? {
          alsoIn: {
            create: [...new Set(item.alsoIn)]
              .filter((k) => k !== item.category)
              .map((categoryKey) => ({ categoryKey, origin: "AUTOMATED" as const, rule: "queue alsoIn" })),
          },
        }
      : {}),
    ...extra,
  };
}
