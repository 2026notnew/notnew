import type { Candidate, SearchParams, SourceAdapter } from "./types";

const OAUTH_URL = "https://api.ebay.com/identity/v1/oauth2/token";
const SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search";

let cachedToken: { value: string; expiresAt: number } | null = null;

/** OAuth app token for the Browse API (cached), or null without keys. */
export async function getToken(): Promise<string | null> {
  const id = process.env.EBAY_CLIENT_ID;
  const secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) return null;

  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }

  const basic = Buffer.from(`${id}:${secret}`).toString("base64");
  const res = await fetch(OAUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope",
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cachedToken.value;
}

type EbayMoney = {
  value?: string;
  currency?: string;
  convertedFromValue?: string;
  convertedFromCurrency?: string;
};

type EbayItem = {
  itemId: string;
  title?: string;
  itemWebUrl?: string;
  price?: EbayMoney;
  currentBidPrice?: EbayMoney;
  conditionId?: string;
  itemCreationDate?: string;
  seller?: { username?: string };
  image?: { imageUrl?: string };
  additionalImages?: { imageUrl?: string }[];
  itemLocation?: { city?: string; stateOrProvince?: string; country?: string };
};

function locationOf(item: EbayItem): string | null {
  const l = item.itemLocation;
  if (!l) return null;
  const parts = [l.city, l.stateOrProvince, l.country].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

function num(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dateOf(v: string | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const ebayAdapter: SourceAdapter = {
  source: "EBAY",

  isConfigured() {
    return !!process.env.EBAY_CLIENT_ID && !!process.env.EBAY_CLIENT_SECRET;
  },

  async search({ query, minPrice, limit, abroad }: SearchParams): Promise<Candidate[]> {
    const token = await getToken();
    if (!token) return [];

    // Search the US marketplace, so prices come back in dollars, and pick
    // where the item is: the US, or one country abroad.
    const country = abroad?.code ?? "US";
    const url = new URL(SEARCH_URL);
    url.searchParams.set("q", query);
    url.searchParams.set("limit", String(Math.min(Math.max(1, limit), 200)));
    url.searchParams.set("sort", "newlyListed");
    url.searchParams.set(
      "filter",
      `price:[${minPrice}..],priceCurrency:USD,buyingOptions:{FIXED_PRICE|AUCTION},itemLocationCountry:${country}`,
    );

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
      },
    });
    if (!res.ok) return [];

    const data = (await res.json()) as { itemSummaries?: EbayItem[] };
    const items = data.itemSummaries ?? [];

    return items
      .filter((i) => i.itemId && i.itemWebUrl && i.title)
      .map((i) => {
        const money = i.price?.value ? i.price : i.currentBidPrice;
        return {
          externalId: i.itemId,
          url: i.itemWebUrl!,
          title: i.title!,
          price: num(money?.value),
          originalPrice: num(money?.convertedFromValue) ?? num(money?.value),
          currency: money?.convertedFromCurrency ?? money?.currency ?? null,
          country: i.itemLocation?.country ?? country,
          location: locationOf(i),
          listedAt: dateOf(i.itemCreationDate),
          conditionId: i.conditionId ?? null,
          seller: i.seller?.username ?? null,
          imageUrl: i.image?.imageUrl ?? null,
          sourceImages: (i.additionalImages ?? [])
            .map((a) => a.imageUrl)
            .filter((u): u is string => !!u)
            .slice(0, 11),
        };
      });
  },
};
