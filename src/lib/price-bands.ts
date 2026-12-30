import { publicKinds } from "@/lib/member-listings";
import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { priceBands, type PriceBand } from "@/lib/price-band";

export type LabeledBand = PriceBand & { group: string };

// One pass over every priced find, kept for an hour per server process, so a
// page of cards costs a Map lookup rather than a query per card.
const TTL_MS = 60 * 60 * 1000;
let memo: { at: number; bands: Promise<Map<string, LabeledBand>> } | null = null;

async function load(): Promise<Map<string, LabeledBand>> {
  const [finds, cats, models] = await Promise.all([
    prisma.find.findMany({
      where: { status: "APPROVED", price: { gt: 0 }, ...publicKinds() },
      select: { id: true, category: true, model: true, price: true },
    }),
    prisma.category.findMany({ select: { key: true, parentKey: true, label: true } }),
    prisma.categoryModel.findMany({ select: { categoryKey: true, slug: true, label: true } }),
  ]);
  const bands = priceBands(
    finds.map((f) => ({ id: f.id, category: f.category, model: f.model, price: f.price! })),
    new Map(cats.map((c) => [c.key, c.parentKey])),
  );
  const catLabel = new Map(cats.map((c) => [c.key, c.label]));
  const modelLabel = new Map(models.map((m) => [`${m.categoryKey}|${m.slug}`, m.label]));
  const out = new Map<string, LabeledBand>();
  for (const [id, b] of bands) {
    const cat = catLabel.get(b.categoryKey) ?? b.categoryKey;
    const model = b.model ? modelLabel.get(`${b.categoryKey}|${b.model}`) : null;
    out.set(id, { ...b, group: model ? `${cat} ${model}` : cat });
  }
  return out;
}

export const getPriceBands = cache((): Promise<Map<string, LabeledBand>> => {
  if (!memo || Date.now() - memo.at > TTL_MS) {
    const bands = load();
    memo = { at: Date.now(), bands };
    bands.catch(() => {
      memo = null;
    });
  }
  return memo.bands;
});
