import type { Candidate, SearchParams, SourceAdapter } from "./types";
import { decode } from "./listing-status";

// Etsy Open API v3. Public listing search uses just the app keystring.
// The search endpoint doesn't return photos, so they come from one batch
// call per search (up to 100 listings at a time).
const SEARCH_URL = "https://openapi.etsy.com/v3/application/listings/active";
const BATCH_URL = "https://openapi.etsy.com/v3/application/listings/batch";

type EtsyImage = { url_fullxfull?: string; url_570xN?: string; rank?: number };
type EtsyListing = {
  listing_id: number;
  title?: string;
  url?: string;
  price?: { amount?: number; divisor?: number; currency_code?: string };
  when_made?: string;
  shop_id?: number;
  num_favorers?: number;
  original_creation_timestamp?: number;
  created_timestamp?: number;
  images?: EtsyImage[];
};

function priceOf(l: EtsyListing): number | null {
  const a = l.price?.amount;
  const d = l.price?.divisor;
  if (typeof a === "number" && typeof d === "number" && d > 0) {
    return Math.round((a / d) * 100) / 100;
  }
  return null;
}

function imageUrls(l: EtsyListing): string[] {
  return [...(l.images ?? [])]
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((i) => i.url_fullxfull ?? i.url_570xN)
    .filter((u): u is string => !!u);
}

async function photosFor(ids: number[], key: string): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!ids.length) return out;
  const url = new URL(BATCH_URL);
  url.searchParams.set("listing_ids", ids.slice(0, 100).join(","));
  url.searchParams.set("includes", "Images");
  try {
    const res = await fetch(url, { headers: { "x-api-key": key } });
    if (!res.ok) return out;
    const data = (await res.json()) as { results?: EtsyListing[] };
    for (const l of data.results ?? []) out.set(l.listing_id, imageUrls(l));
  } catch {
    // No photos means these listings are filtered out; the next run retries.
  }
  return out;
}

export const etsyAdapter: SourceAdapter = {
  source: "ETSY",

  isConfigured() {
    return !!process.env.ETSY_API_KEY;
  },

  async search({ query, minPrice, limit, abroad }: SearchParams): Promise<Candidate[]> {
    const key = process.env.ETSY_API_KEY;
    if (!key) return [];

    const url = new URL(SEARCH_URL);
    url.searchParams.set("keywords", query);
    url.searchParams.set("min_price", String(minPrice));
    url.searchParams.set("currency", "USD");
    url.searchParams.set("limit", String(Math.min(Math.max(1, limit), 100)));
    url.searchParams.set("sort_on", "created");
    url.searchParams.set("sort_order", "desc");
    url.searchParams.set("shop_location", abroad?.name ?? "United States");

    const res = await fetch(url, { headers: { "x-api-key": key } });
    if (!res.ok) return [];

    const data = (await res.json()) as { results?: EtsyListing[] };
    const listings = (data.results ?? []).filter((l) => l.listing_id && l.url && l.title);
    const photos = await photosFor(
      listings.map((l) => l.listing_id),
      key,
    );

    return listings.map((l) => {
      const imgs = photos.get(l.listing_id) ?? imageUrls(l);
      const created = l.original_creation_timestamp ?? l.created_timestamp;
      const currency = l.price?.currency_code ?? "USD";
      return {
        externalId: `etsy:${l.listing_id}`,
        url: l.url!,
        title: decode(l.title!),
        price: currency === "USD" ? priceOf(l) : null, // converted by the queue
        originalPrice: priceOf(l),
        currency,
        country: abroad?.code ?? "US",
        location: abroad ? abroad.name : null,
        listedAt: created ? new Date(created * 1000) : null,
        whenMade: l.when_made ?? null,
        seller: l.shop_id ? `etsy-shop:${l.shop_id}` : null,
        favorites: typeof l.num_favorers === "number" ? l.num_favorers : null,
        imageUrl: imgs[0] ?? null,
        sourceImages: imgs.slice(1, 12),
      };
    });
  },
};
