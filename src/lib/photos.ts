/**
 * What counts as a photo: an http(s) URL. Data URIs (lazy-load placeholder
 * GIFs scraped from shop pages) and blanks don't. The Find."hasPhoto" column
 * is kept by a database trigger using the same rule
 * (migration 20261213190000_find_has_photo).
 */

export const NO_PHOTO_MSG = "A find needs at least one photo before it can be approved or published.";

export function isPhotoUrl(u: string | null | undefined): boolean {
  return typeof u === "string" && /^https?:\/\/\S+$/i.test(u.trim());
}

export function hasPhoto(f: { images: readonly string[]; sourceImages: readonly string[] }): boolean {
  return [...f.images, ...f.sourceImages].some(isPhotoUrl);
}
