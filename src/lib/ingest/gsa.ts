import type { Candidate, SearchParams, SourceAdapter } from "./types";
import { matchesQuery } from "./feed-parse";

// GSA Auctions, the federal government's surplus auctions, through its
// official public API (https://gsa.github.io/auctions_api). It needs a free
// api.data.gov key in GSA_API_KEY (sign up at https://api.data.gov/signup).
// The API takes no search terms and returns every open lot, so one call per
// run is shared by all GSA saved searches, and each search keeps the lots
// whose name matches its query ("*" for all, "lathe|anvil" for either).
// Surplus is mostly modern office and fleet stock: the queue's filters keep
// only lots whose name dates them 20+ years back or says vintage.

const API_URL = "https://api.gsa.gov/assets/gsaauctions/v2/auctions";
const CACHE_MS = 15 * 60_000;

export type GsaLot = {
  SaleNo?: string;
  LotNo?: number | string;
  ItemName?: string;
  AucStartDt?: string;
  AucEndDt?: string;
  PropertyCity?: string;
  PropertyState?: string;
  AuctionStatus?: string;
  HighBidAmount?: string | number;
  AgencyName?: string;
  ItemDescURL?: string;
  ImageURL?: string;
};

let cache: { at: number; lots: Promise<GsaLot[]> } | null = null;

async function allLots(key: string): Promise<GsaLot[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.lots;
  const lots = (async () => {
    const res = await fetch(API_URL, {
      headers: { "X-API-KEY": key, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`GSA Auctions failed: ${res.status}`);
    const data = (await res.json()) as GsaLot[] | { Results?: GsaLot[]; results?: GsaLot[] };
    return Array.isArray(data) ? data : (data.Results ?? data.results ?? []);
  })();
  cache = { at: Date.now(), lots };
  lots.catch(() => (cache = null));
  return lots;
}

function money(v: string | number | undefined): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** One GSA lot as a queue candidate. Pure. */
export function gsaCandidate(lot: GsaLot): Candidate | null {
  if (!lot.ItemName || !lot.ItemDescURL || !lot.SaleNo) return null;
  if (lot.AuctionStatus && /closed|ended|cancel|sold|award/i.test(lot.AuctionStatus)) return null;
  const place = [lot.PropertyCity, lot.PropertyState].filter(Boolean).join(", ");
  return {
    externalId: `gsa:${lot.SaleNo}-${lot.LotNo ?? 0}`,
    url: lot.ItemDescURL,
    title: lot.ItemName.replace(/\s+/g, " ").trim(),
    price: money(lot.HighBidAmount),
    location: place || null,
    country: "US",
    imageUrl: lot.ImageURL || null,
    sourceImages: [],
    listedAt: lot.AucStartDt ? new Date(lot.AucStartDt) : null,
    seller: lot.AgencyName ? `gsa:${lot.AgencyName}` : null,
  };
}

export const gsaAdapter: SourceAdapter = {
  source: "GSA_AUCTIONS",

  isConfigured() {
    return !!process.env.GSA_API_KEY;
  },

  async search({ query, minPrice, abroad }: SearchParams): Promise<Candidate[]> {
    const key = process.env.GSA_API_KEY;
    if (!key || abroad) return [];
    return (await allLots(key))
      .filter((lot) => lot.ItemName && matchesQuery(lot.ItemName, query))
      .map(gsaCandidate)
      .filter((c): c is Candidate => c !== null && (c.price === null || c.price >= minPrice));
  },
};
