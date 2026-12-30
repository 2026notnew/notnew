"use client";

import { useState, type ImgHTMLAttributes, type ReactNode } from "react";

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

// Simple 48x48 line icons, drawn with currentColor. No requests, light/dark via text colour.
const ICONS: Record<PlaceholderKind, ReactNode> = {
  photo: (<><rect x="6" y="10" width="36" height="28" rx="4" /><circle cx="17" cy="21" r="3" /><path d="M6 33l10-9 8 7 6-5 12 10" /></>),
  record: (<><circle cx="24" cy="24" r="18" /><circle cx="24" cy="24" r="6" /><circle cx="24" cy="24" r="1.2" /><path d="M10 14a18 18 0 0 1 9-7" /></>),
  art: (<><rect x="8" y="6" width="32" height="36" rx="2" /><rect x="13" y="11" width="22" height="26" /><path d="M13 31l7-8 5 5 4-4 6 7" /></>),
  book: (<><path d="M8 8h13a3 3 0 0 1 3 3v29a3 3 0 0 0-3-3H8z" /><path d="M40 8H27a3 3 0 0 0-3 3v29a3 3 0 0 1 3-3h13z" /></>),
  clothing: (<><path d="M24 12a4 4 0 1 1 4 4l-4 3v3" /><path d="M24 22L6 33a3 3 0 0 0 2 5h32a3 3 0 0 0 2-5z" /></>),
  collectible: (<><path d="M24 6l5 11 12 1.5-9 8 2.5 12L24 32.5 13.5 38.5 16 26.5l-9-8L19 17z" /></>),
  electronics: (<><rect x="6" y="14" width="36" height="24" rx="3" /><circle cx="19" cy="26" r="6" /><path d="M31 21h6M31 26h6M31 31h6M14 14l16-8" /></>),
  home: (<><path d="M12 22V10a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3v12" /><path d="M8 22a3 3 0 0 1 6 0v6h20v-6a3 3 0 0 1 6 0v12H8z" /><path d="M12 34v6M36 34v6" /></>),
  militaria: (<><path d="M24 6l15 5v11c0 9-6 15-15 20C15 37 9 31 9 22V11z" /><path d="M24 15v18M16 23h16" /></>),
  car: (<><path d="M7 28l3-9a3 3 0 0 1 3-2h22a3 3 0 0 1 3 2l3 9v7H7z" /><circle cx="15" cy="30" r="2.5" /><circle cx="33" cy="30" r="2.5" /><path d="M7 28h34M11 35v4M37 35v4" /></>),
  music: (<><path d="M18 34V10l20-4v24" /><circle cx="13" cy="35" r="5" /><circle cx="33" cy="31" r="5" /></>),
  camera: (<><path d="M6 17a3 3 0 0 1 3-3h6l3-5h12l3 5h6a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" /><circle cx="24" cy="26" r="7" /></>),
  science: (<><path d="M19 6h10M21 6v12L9 38a3 3 0 0 0 3 4h24a3 3 0 0 0 3-4L27 18V6" /><path d="M14 30h20" /></>),
  sports: (<><circle cx="24" cy="24" r="18" /><path d="M6 24h36M24 6c-8 6-8 30 0 36M24 6c8 6 8 30 0 36" /></>),
  tools: (<><path d="M33 7a9 9 0 0 0-8 12L8 36a3 3 0 0 0 4 4l17-17a9 9 0 0 0 12-8l-6 5-5-1-1-5z" /></>),
  toy: (<><rect x="8" y="22" width="32" height="18" rx="2" /><path d="M12 22v-5h8v5M28 22v-5h8v5M16 17v-3M32 17v-3" /></>),
  watch: (<><circle cx="24" cy="24" r="11" /><path d="M24 17v7l5 3M19 13l1-7h8l1 7M19 35l1 7h8l1-7" /></>),
};

/**
 * Neutral on-brand stand-in for a photo that is missing or failed to load:
 * an inline line icon for the kind of find, in muted tones that work in light
 * and dark. `card` fills its box; `hero` holds a fixed shape so a collapsed
 * (auto-height) container, like the find page, still gets a proper panel;
 * `thumb` is icon-only for small rows.
 */
export function PhotoPlaceholder({
  label,
  kind = "photo",
  variant = "card",
  className = "",
}: {
  label?: string;
  kind?: PlaceholderKind;
  variant?: "card" | "hero" | "thumb";
  className?: string;
}) {
  const box = variant === "hero" ? "aspect-[4/3] max-h-[60vh] w-full" : "h-full w-full";
  const icon = variant === "hero" ? "h-28 w-28" : variant === "thumb" ? "h-1/2 w-1/2 min-h-5 min-w-5" : "h-1/3 w-1/3 min-h-8 min-w-8 max-h-20 max-w-20";
  return (
    <div
      role="img"
      aria-label={label ? `${label} (photo unavailable)` : "Photo unavailable"}
      data-photo-placeholder
      className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-100 to-zinc-200 text-zinc-400 dark:from-zinc-900 dark:to-zinc-800 dark:text-zinc-500 ${box} ${className}`}
    >
      <svg viewBox="0 0 48 48" className={icon} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {ICONS[kind]}
      </svg>
      {variant !== "thumb" && (
        <span className="text-xs font-medium uppercase tracking-wider" aria-hidden="true">Photo unavailable</span>
      )}
    </div>
  );
}

/**
 * An <img> that swaps itself for the placeholder if the photo 404s or is
 * blocked. The placeholder fills the same box (h-full w-full) so layout does
 * not jump; pass the same sizing classes you would give the img.
 */
export function SafeImg({
  src,
  alt = "",
  className = "",
  kind,
  variant = "thumb",
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src: string; kind?: PlaceholderKind; variant?: "card" | "hero" | "thumb" }) {
  // Track which src failed, so a new src gets a fresh try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  if (failed) return <PhotoPlaceholder label={alt || undefined} kind={kind} variant={variant} className={variant === "hero" ? "" : className.replace(/\bobject-\S+|\b(?:max-h|h-auto|w-auto|mx-auto)\S*/g, "")} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img
      // A failure before hydration never fires onError, so check on attach.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailedSrc(src);
      }}
      src={src}
      alt={alt}
      className={className}
      onError={() => setFailedSrc(src)} {...rest} />;
}
