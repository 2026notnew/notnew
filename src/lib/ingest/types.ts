import type { SourceSite } from "@prisma/client";

/** A normalized candidate item returned by a source adapter. */
export type Candidate = {
  externalId: string; // stable id from the source, for dedup
  url: string;
  title: string;
  price: number | null; // in US dollars where the source converts it
  location: string | null;
  imageUrl: string | null; // hero candidate, cached to S3 only on approve
  sourceImages: string[]; // additional hotlinked photos
  // Optional details the daily queue uses to filter and rank.
  originalPrice?: number | null; // as listed, in `currency`
  currency?: string | null;
  country?: string | null; // ISO code of where the item is
  listedAt?: Date | null;
  conditionId?: string | null; // eBay
  whenMade?: string | null; // Etsy
  seller?: string | null;
  favorites?: number | null; // Etsy
  yearHint?: string | null; // Reverb's "year" field ("1965", "Late 50s")
  /** The site it came from, when a search covers several (niche forums). */
  source?: SourceSite;
  /** The site's own rules only allow old things (the HAMB: pre-1965). */
  oldItemsOnly?: boolean;
};

export type SearchParams = {
  query: string;
  minPrice: number;
  limit: number;
  region?: string | null; // used by regional sources like Craigslist
  /** The saved search's category; niche-site feeds are picked by it. */
  category?: string; // a Category key
  /** Search one country abroad instead of the US (eBay, Etsy, Reverb). */
  abroad?: { code: string; name: string } | null;
};

export interface SourceAdapter {
  source: SourceSite;
  /** True when the adapter has the credentials it needs to run. */
  isConfigured(): boolean;
  search(params: SearchParams): Promise<Candidate[]>;
}
