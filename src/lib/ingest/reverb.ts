import type { Candidate, SearchParams, SourceAdapter } from "./types";

// Reverb's official API (music gear). Listing search needs a personal access
// token: Reverb > My Profile > API & Integrations > Generate New Token, with
// the "public" scope only. Put it in REVERB_API_TOKEN. Reverb's documented
// read limit is 2,000 requests a minute; a daily run makes one per search
// and market. Brand-new and B-stock listings are dropped here, and the
// queue's filters then want a year 20+ years back or a vintage word.

const SEARCH_URL = "https://api.reverb.com/api/listings";

type ReverbLink = { href?: string };
export type ReverbListing = {
  id?: number | string;
  title?: string;
  year?: string | null;
  created_at?: string;
  shop_name?: string;
  condition?: { slug?: string; display_name?: string };
  price?: { amount?: string | number; currency?: string };
  location?: { country_code?: string; region?: string; locality?: string };
  photos?: { _links?: { full?: ReverbLink; large_crop?: ReverbLink } }[];
  _links?: { web?: ReverbLink; photo?: ReverbLink };
};

const NEW_CONDITIONS = /brand.?new|b.?stock/i;

/** One Reverb listing as a queue candidate, or null if it's new. Pure. */
export function reverbCandidate(l: ReverbListing, market: string): Candidate | null {
  const condition = l.condition?.slug ?? l.condition?.display_name ?? "";
  if (NEW_CONDITIONS.test(condition)) return null;
  const url = l._links?.web?.href;
  if (!l.id || !l.title || !url) return null;

  const photos = (l.photos ?? [])
    .map((p) => p._links?.full?.href ?? p._links?.large_crop?.href)
    .filter((u): u is string => !!u);
  const hero = photos[0] ?? l._links?.photo?.href ?? null;

  const amount = Number(l.price?.amount);
  const currency = (l.price?.currency ?? "USD").toUpperCase();
  const hasAmount = Number.isFinite(amount) && amount > 0;
  const place = [l.location?.locality, l.location?.region].filter(Boolean).join(", ");

  return {
    externalId: `reverb:${l.id}`,
    url,
    title: l.title,
    price: hasAmount && currency === "USD" ? amount : null,
    originalPrice: hasAmount ? amount : null,
    currency,
    location: place || null,
    country: (l.location?.country_code ?? market).toUpperCase(),
    imageUrl: hero,
    sourceImages: photos.filter((p) => p !== hero).slice(0, 11),
    listedAt: l.created_at ? new Date(l.created_at) : null,
    conditionId: condition || null,
    seller: l.shop_name ? `reverb-shop:${l.shop_name}` : null,
    yearHint: l.year ?? null,
  };
}

export const reverbAdapter: SourceAdapter = {
  source: "REVERB",

  isConfigured() {
    return !!process.env.REVERB_API_TOKEN;
  },

  async search({ query, minPrice, limit, abroad }: SearchParams): Promise<Candidate[]> {
    const token = process.env.REVERB_API_TOKEN;
    if (!token) return [];
    const market = abroad?.code ?? "US";

    const url = new URL(SEARCH_URL);
    url.searchParams.set("query", query);
    url.searchParams.set("price_min", String(minPrice));
    url.searchParams.set("year_max", String(new Date().getFullYear() - 20));
    url.searchParams.set("item_region", market);
    url.searchParams.set("per_page", String(Math.min(limit, 50)));

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/hal+json",
        "Accept-Version": "3.0",
        "X-Display-Currency": "USD",
      },
    });
    if (!res.ok) throw new Error(`Reverb search failed: ${res.status}`);
    const data = (await res.json()) as { listings?: ReverbListing[] };
    return (data.listings ?? [])
      .map((l) => reverbCandidate(l, market))
      .filter((c): c is Candidate => c !== null);
  },
};
