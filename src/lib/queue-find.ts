import type { Prisma, QueueItem } from "@prisma/client";
import { eraLabel } from "@/lib/sourcing/voices";

/** A queue item's fields as a new Find. Approve and the bulk actions share it. */
export function findDataFrom(
  item: QueueItem,
  extra: Pick<Prisma.FindUncheckedCreateInput, "description" | "status" | "featured" | "voice" | "submittedBy"> &
    Partial<Pick<Prisma.FindUncheckedCreateInput, "featuredReason" | "featuredAt">>,
): Prisma.FindUncheckedCreateInput {
  return {
    url: item.url,
    title: item.title,
    category: item.category,
    subcategories: item.subcategories,
    sourceSite: item.source,
    sourceName: item.sourceName,
    country: item.country,
    model: item.model,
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
    images: [],
    sourceImages: [item.imageUrl, ...item.sourceImages],
    externalId: item.externalId,
    autoIngested: true,
    origin: item.origin,
    ...extra,
  };
}
