"use client";

import { useState, type ImgHTMLAttributes } from "react";

/** Neutral on-brand placeholder: inline SVG, no network request, follows text colour (light/dark). */
export function PhotoPlaceholder({ label, className = "" }: { label?: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label={label || "Photo unavailable"}
      data-photo-placeholder
      className={`flex h-full w-full items-center justify-center bg-zinc-100 text-zinc-300 dark:bg-zinc-900 dark:text-zinc-700 ${className}`}
    >
      <svg viewBox="0 0 48 48" className="h-1/3 max-h-16 min-h-5 w-1/3 max-w-16 min-w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="6" y="10" width="36" height="28" rx="4" />
        <circle cx="17" cy="21" r="3" />
        <path d="M6 33l10-9 8 7 6-5 12 10" />
      </svg>
    </div>
  );
}

/**
 * An <img> that swaps itself for the placeholder if the photo 404s or is
 * blocked. The placeholder fills the same box (h-full w-full) so layout does
 * not jump; pass the same sizing classes you would give the img.
 */
export function SafeImg({ src, alt = "", className = "", ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // Track which src failed, so a new src gets a fresh try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  if (failed) return <PhotoPlaceholder label={alt || undefined} className={className.replace(/\bobject-\S+|\b(?:max-h|h-auto|w-auto|mx-auto)\S*/g, "")} />;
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
