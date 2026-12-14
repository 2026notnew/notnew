/**
 * Nightly: today's ECB reference rates into FxRate, then every price kept in a
 * foreign currency gets its dollar figure (Find.price, QueueItem.priceUsd)
 * recomputed, so sorting, filters and price bands track the exchange rate.
 *
 * Usage: npx tsx scripts/refresh-fx.ts [--dry-run]
 */
import { ratesFromEcb } from "../src/lib/money";

const ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const { prisma } = await import("../src/lib/prisma");
  const res = await fetch(ECB, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`ECB ${res.status}`);
  const xml = await res.text();
  const rates = ratesFromEcb(xml);
  const asOf = new Date(xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1] ?? Date.now());
  if (!rates.EUR || Object.keys(rates).length < 10) throw new Error("ECB file had no usable rates");

  if (!dryRun) {
    await prisma.$transaction(
      Object.entries(rates).map(([currency, usdPer]) =>
        prisma.fxRate.upsert({ where: { currency }, create: { currency, usdPer, asOf }, update: { usdPer, asOf } }),
      ),
    );
  }

  const usd = (amount: number, currency: string) => {
    const r = rates[currency];
    return r ? Math.round(amount * r * 100) / 100 : null;
  };
  let finds = 0;
  let queue = 0;
  const foreign = { priceCurrency: { not: "USD" }, priceAmount: { not: null } };
  for (const f of await prisma.find.findMany({ where: foreign, select: { id: true, price: true, priceAmount: true, priceCurrency: true } })) {
    const price = usd(f.priceAmount!, f.priceCurrency!);
    if (price == null || price === f.price) continue;
    finds++;
    if (!dryRun) await prisma.find.update({ where: { id: f.id }, data: { price } });
  }
  for (const q of await prisma.queueItem.findMany({ where: foreign, select: { id: true, priceUsd: true, priceAmount: true, priceCurrency: true } })) {
    const priceUsd = usd(q.priceAmount!, q.priceCurrency!);
    if (priceUsd == null || priceUsd === q.priceUsd) continue;
    queue++;
    if (!dryRun) await prisma.queueItem.update({ where: { id: q.id }, data: { priceUsd } });
  }
  const show = ["EUR", "GBP", "CAD", "JPY"].map((c) => `${c} $${rates[c]?.toFixed(4)}`).join(" · ");
  console.log(
    `${new Date().toISOString()} fx ${asOf.toISOString().slice(0, 10)}: ${Object.keys(rates).length} rates (${show}); ` +
      `repriced ${finds} finds, ${queue} queue items${dryRun ? " (dry run)" : ""}`,
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
