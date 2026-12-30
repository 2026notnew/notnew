/**
 * Fill Find.country (and QueueItem.country) where it is still empty, using the
 * same inference as the importer: shop rule, place text, country-code domain,
 * single-country currency. Dry run unless --apply.
 *
 * Usage: npx tsx scripts/backfill-country.ts [--apply]
 */
import dotenv from "dotenv";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "../src/lib/prisma";
import { linked } from "../src/lib/member-listings";
import { inferCountry } from "../src/lib/country";
dotenv.config({ path: ".env.local" });

const apply = process.argv.includes("--apply");
const RULES = JSON.parse(readFileSync(join(__dirname, "..", "config", "import-finds.json"), "utf8")) as {
  shops: { match: string[]; country?: string }[];
  shopCountries?: Record<string, string>;
};
const SYMBOL: Record<string, string> = { "£": "GBP", "€": "EUR", "¥": "JPY", "A$": "AUD", "C$": "CAD", CHF: "CHF" };

function shopCountry(name: string | null, url: string): string | null {
  const hay = `${name ?? ""} ${url}`.toLowerCase();
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
  return RULES.shops.find((s) => s.match.some((m) => hay.includes(m)))?.country ?? RULES.shopCountries?.[host] ?? null;
}
function currencyOf(priceText: string | null): string | null {
  if (!priceText) return null;
  for (const [sym, cur] of Object.entries(SYMBOL)) if (priceText.includes(sym)) return cur;
  return priceText.match(/\b(GBP|EUR|JPY|AUD|CAD|CHF|SEK|DKK|NOK|NZD)\b/)?.[1] ?? null;
}

async function main() {
  const queue = await prisma.queueItem.findMany({
    where: { country: null },
    select: { id: true, url: true, sourceName: true, location: true, priceText: true },
  });
  const qFill = queue
    .map((q) => ({ id: q.id, country: inferCountry({ shop: shopCountry(q.sourceName, q.url), place: q.location, url: q.url, currency: currencyOf(q.priceText) }) }))
    .filter((x) => x.country);

  const findsAll = await prisma.find.findMany({
    where: { country: null },
    select: { id: true, url: true, sourceName: true, location: true, queueItem: { select: { country: true, priceText: true } } },
  });
  const finds = linked(findsAll);
  const fFill = finds
    .map((f) => {
      const q = f.queueItem;
      return {
        id: f.id,
        country: inferCountry({ given: q?.country, shop: shopCountry(f.sourceName, f.url), place: f.location, url: f.url, currency: currencyOf(q?.priceText ?? null) }),
      };
    })
    .filter((x) => x.country);

  const tally = (xs: { country: string | null }[]) =>
    Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x.country!] = (m[x.country!] ?? 0) + 1), m), {}))
      .sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(", ");
  console.log(`queue: ${qFill.length} of ${queue.length} empty filled (${tally(qFill)})`);
  console.log(`finds: ${fFill.length} of ${finds.length} empty filled (${tally(fFill)})`);
  if (!apply) return console.log("(dry run)");
  await prisma.$transaction([
    ...qFill.map((x) => prisma.queueItem.update({ where: { id: x.id }, data: { country: x.country, abroad: x.country !== "US" } })),
    ...fFill.map((x) => prisma.find.update({ where: { id: x.id }, data: { country: x.country } })),
  ]);
  console.log("applied");
}

main().finally(() => prisma.$disconnect());
