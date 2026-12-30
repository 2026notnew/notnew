// Plain module (no "use client") so server components can call these.

export type PlaceholderKind =
  | "photo" | "record" | "art" | "book" | "clothing" | "collectible" | "electronics" | "home"
  | "militaria" | "car" | "music" | "camera" | "science" | "sports" | "tools" | "toy" | "watch";

const KIND_BY_TOP: Record<string, PlaceholderKind> = {
  "records-media": "record", "art-posters": "art", "books-maps-comics": "book", "clothing-jewelry": "clothing",
  collectibles: "collectible", electronics: "electronics", "home-design": "home", militaria: "militaria",
  motoring: "car", "musical-instruments": "music", photography: "camera", "science-technology": "science",
  sports: "sports", "tools-garage": "tools", "toys-games": "toy", "watches-clocks": "watch",
};

/** Icon kind from a find's top-level category slug (the second segment of its URL). */
export function placeholderKind(topSlug?: string | null): PlaceholderKind {
  return (topSlug && KIND_BY_TOP[topSlug]) || "photo";
}

/** Kind from a find link like /finds/records-media/some-title-id. */
export function kindFromHref(href: string): PlaceholderKind {
  return placeholderKind(href.split("/")[2]);
}
