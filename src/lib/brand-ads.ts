/**
 * Brand advertising: a maker's print ads, dealer signs and shop displays go to
 * Collectibles > Advertising & Signs > <maker> (e.g. Watch Advertising > Rolex)
 * and are cross-listed to the maker's own category (Wristwatches > Rolex).
 * Posters stay in Posters and only gain the cross-lists. Plain words from
 * config/brand-ads.json; no AI. Pure, so the importer and the sourcing run
 * decide the same way.
 */

import rulesJson from "../../config/brand-ads.json" with { type: "json" };
import { hasKeyword, words } from "./posters";

export type BrandAdRules = {
  adWords: string[];
  signWords: string[];
  notAd: string[];
  makers: { words: string[]; ad: string; brand: string }[];
  /** A previous category worth keeping as a cross-list when an item moves (a Rolex racing ad stays in Motorsport too). */
  keepAsCrossList: string[];
};

export const BRAND_AD_RULES = rulesJson as BrandAdRules;

export type BrandAdVerdict = { category: string; alsoIn: string[]; rule: string | null };

export function brandAdRoute(
  category: string,
  item: { title: string; note?: string | null },
  valid?: Set<string>,
  rules: BrandAdRules = BRAND_AD_RULES,
): BrandAdVerdict {
  const none = { category, alsoIn: [], rule: null };
  let text = words(`${item.title} ${item.note ?? ""}`);
  for (const k of rules.notAd) text = text.split(words(k)).join(" ");
  const maker = rules.makers.find((m) => m.words.some((w) => hasKeyword(text, w)));
  if (!maker) return none;
  // A poster naming a maker is its advertising already.
  const poster = category === "POSTERS" || category.startsWith("POSTERS_");
  const sign = !poster && rules.signWords.some((w) => hasKeyword(text, w));
  if (!poster && !sign && !rules.adWords.some((w) => hasKeyword(text, w))) return none;

  const ok = (k: string) => !valid || valid.has(k);
  const target = poster ? category : ok(maker.ad) ? maker.ad : category;
  if (!poster && target === category && !ok(maker.brand)) return none;

  const also = [maker.brand];
  if (poster) also.unshift(maker.ad);
  if (sign) also.push("SIGNS");
  if (target !== category && rules.keepAsCrossList.includes(category)) also.push(category);
  const alsoIn = [...new Set(also)].filter((k) => k !== target && ok(k));
  return { category: target, alsoIn, rule: `brand-ads: ${maker.words[0]} ${poster ? "poster" : sign ? "sign" : "ad"}` };
}
