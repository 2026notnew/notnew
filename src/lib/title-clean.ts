/**
 * Seller-listing noise at the end of a title: "... - AS OF DEC 21" status
 * stamps and shop stock numbers in all-caps titles ("... EXCELSIOR 104477").
 * Pure; used when a queue item becomes a find. Never returns an empty title.
 */
const AS_OF = /\s*[-–—,(]?\s*\bAS OF\s+[A-Z]{3,9}\.?\s*\d{1,2}(?:,?\s*\d{4})?\)?\s*$/i;
const STOCK_NO = /\s+#?\d{5,7}\s*$/;

export function cleanTitle(title: string): string {
  let t = title.trim();
  const before = t;
  t = t.replace(AS_OF, "").trim();
  // Only shouted titles (a shop's stock-list style); a lowercase "Model 12345" can be a real model.
  const letters = t.replace(/[^A-Za-z]/g, "");
  const shouted = letters.length >= 6 && letters === letters.toUpperCase();
  if (shouted) t = t.replace(STOCK_NO, "").trim();
  t = t.replace(/\s*[-–—,]\s*$/, "").trim();
  return t.length >= 4 ? t : before;
}
