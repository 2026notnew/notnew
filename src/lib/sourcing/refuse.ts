/**
 * Items notnew never carries (config/refuse.json): checked before anything is queued,
 * by the inbox importer and by the daily feeds. Pure, so `npm run test:sourcing` covers it.
 */
import config from "../../../config/refuse.json" with { type: "json" };

type Rule = { name: string; pattern: string; flags: string };
const compile = (rules: Rule[]) => rules.map((r) => ({ name: r.name, re: new RegExp(r.pattern, r.flags) }));
const LISTING = compile(config.listing);
const SELLER = compile(config.sellerText);

/** Why a listing is refused, as "rule: matched text", or null when it may be queued. */
export function refusedFor(listing: string, sellerText?: string | null): string | null {
  for (const r of LISTING) {
    const m = listing.match(r.re);
    if (m) return `${r.name}: "${m[0]}"`;
  }
  if (sellerText) {
    for (const r of SELLER) {
      const m = sellerText.match(r.re);
      if (m) return `${r.name} (seller text): "${m[0]}"`;
    }
  }
  return null;
}
