/** Shared by staff edits and the listing checker, so both can be undone. */

// Editable state we snapshot into revision history for undo.
export type FindSnapshot = {
  title: string;
  description: string;
  url: string | null; // null for a member listing
  category: string;
  sourceSite: string;
  price: number | null;
  priceAmount?: number | null; // older snapshots predate these two
  priceCurrency?: string | null;
  eraTag: string | null;
  condition?: string; // older snapshots predate it
  location: string | null;
  expiresAt: string | null;
  availability: string;
  featured: boolean;
  images: string[];
  sourceImages: string[];
};

export function snapshotOf(f: {
  title: string;
  description: string;
  url: string | null; // null for a member listing
  category: string;
  sourceSite: string;
  price: number | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  eraTag: string | null;
  condition: string;
  location: string | null;
  expiresAt: Date | null;
  availability: string;
  featured: boolean;
  images: string[];
  sourceImages: string[];
}): FindSnapshot {
  return {
    title: f.title,
    description: f.description,
    url: f.url,
    category: f.category,
    sourceSite: f.sourceSite,
    price: f.price,
    priceAmount: f.priceAmount,
    priceCurrency: f.priceCurrency,
    eraTag: f.eraTag,
    condition: f.condition,
    location: f.location,
    expiresAt: f.expiresAt ? f.expiresAt.toISOString() : null,
    availability: f.availability,
    featured: f.featured,
    images: f.images,
    sourceImages: f.sourceImages,
  };
}
