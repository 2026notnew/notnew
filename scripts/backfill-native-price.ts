/**
 * One-off: fill priceAmount/priceCurrency (the seller's own price) for queue
 * items and finds from the text they were listed at; dollar listings get the
 * dollar figure. Dry run unless --apply.
 */
import { parsePrice } from "../src/lib/money";

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const items = await prisma.queueItem.findMany({
    where: { priceAmount: null },
    select: { id: true, priceUsd: true, priceText: true, findId: true },
  });
  const byFind = new Map<string, { amount: number; currency: string }>();
  const tally: Record<string, number> = {};
  let unreadable = 0;
  for (const q of items) {
    const p = q.priceText
      ? parsePrice(q.priceText, "USD")
      : q.priceUsd != null
        ? { amount: q.priceUsd, currency: "USD" }
        : null;
    if (q.priceText && (!p || p.currency === "USD")) {
      unreadable++;
      console.log(`  can't read "${q.priceText}" (${q.id})`);
      continue;
    }
    if (!p) continue;
    tally[p.currency] = (tally[p.currency] ?? 0) + 1;
    if (q.findId) byFind.set(q.findId, { amount: p.amount, currency: p.currency });
    if (apply) await prisma.queueItem.update({ where: { id: q.id }, data: { priceAmount: p.amount, priceCurrency: p.currency } });
  }
  let finds = 0;
  for (const f of await prisma.find.findMany({ where: { priceAmount: null }, select: { id: true, price: true } })) {
    const p = byFind.get(f.id) ?? (f.price != null ? { amount: f.price, currency: "USD" } : null);
    if (!p) continue;
    finds++;
    if (apply) await prisma.find.update({ where: { id: f.id }, data: { priceAmount: p.amount, priceCurrency: p.currency } });
  }
  console.log(`queue items by currency: ${JSON.stringify(tally)}; unreadable ${unreadable}; finds filled ${finds}${apply ? "" : " (dry run)"}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
