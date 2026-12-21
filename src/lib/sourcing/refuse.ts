/**
 * Kept for older callers and tests: the block rules of config/moderation-rules.json
 * (which absorbed config/refuse.json on 2026-12-21), as one string or null.
 */
import { moderate } from "./moderate";

/** Why a listing is refused, as "rule: name (\"matched text\")", or null when it may be queued. */
export function refusedFor(listing: string, sellerText?: string | null): string | null {
  const v = moderate({ title: listing, sellerText });
  return v?.action === "block" ? v.reason : null;
}
