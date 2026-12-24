/**
 * Price changes on listed finds, as the nightly shop feeds see them
 * (scripts/feed-shops.ts). Plain arithmetic; no model calls. A change is
 * believed only in the same currency and within sane bounds, because a feed
 * that misreads a price (a dropped decimal, a "price on request" dummy)
 * would otherwise show as a 90% drop.
 */
import type { PrismaClient } from "@prisma/client";

export type Asking = { amount: number; currency: string };

/** Below this a change is rounding or a feed's currency wobble, not a new price. */
const MIN_CHANGE = 0.03;
/** Outside this ratio it's more likely a misread than a real price. */
const MAX_RATIO = 4;
/** A drop shows on cards this long. */
export const DROP_DAYS = 30;

export function priceChange(before: Asking | null, after: Asking | null): "drop" | "rise" | null {
  if (!before || !after || before.amount <= 0 || after.amount <= 0) return null;
  if (before.currency.toUpperCase() !== after.currency.toUpperCase()) return null;
  const r = after.amount / before.amount;
  if (r > MAX_RATIO || r < 1 / MAX_RATIO) return null;
  if (Math.abs(after.amount - before.amount) < 1 || Math.abs(1 - r) < MIN_CHANGE) return null;
  return r < 1 ? "drop" : "rise";
}

/** Show "was $X" on this find? Only a recent drop, and only while the price is still lower. */
export function shownDrop(f: { price: number | null; priceWas: number | null; priceDroppedAt: Date | null }, now = new Date()): number | null {
  if (f.price == null || f.priceWas == null || !f.priceDroppedAt) return null;
  if (f.price >= f.priceWas) return null;
  return now.getTime() - f.priceDroppedAt.getTime() <= DROP_DAYS * 86_400_000 ? f.priceWas : null;
}

export type Observed = {
  findId: string;
  createdAt: Date;
  before: Asking;
  beforeUsd: number | null;
  after: Asking;
};

/**
 * Records the changes among what a feed saw: the new price on the find, a
 * FindPrice row (plus one for the original price the first time), and for a
 * drop the "was" price. Returns how many dropped and rose.
 */
export async function recordPrices(db: PrismaClient, seen: Observed[], usdPer: Record<string, number>, now = new Date()) {
  const tally = { drops: 0, rises: 0 };
  for (const o of seen) {
    const dir = priceChange(o.before, o.after);
    if (!dir) continue;
    const rate = usdPer[o.after.currency.toUpperCase()] ?? (o.after.currency.toUpperCase() === "USD" ? 1 : null);
    const usd = rate ? Math.round(o.after.amount * rate * 100) / 100 : null;
    const first = (await db.findPrice.count({ where: { findId: o.findId } })) === 0;
    await db.$transaction([
      ...(first ? [db.findPrice.create({ data: { findId: o.findId, amount: o.before.amount, currency: o.before.currency.toUpperCase(), seenAt: o.createdAt } })] : []),
      db.findPrice.create({ data: { findId: o.findId, amount: o.after.amount, currency: o.after.currency.toUpperCase(), seenAt: now } }),
      db.find.update({
        where: { id: o.findId },
        data: {
          priceAmount: o.after.amount,
          priceCurrency: o.after.currency.toUpperCase(),
          ...(usd != null ? { price: usd } : {}),
          ...(dir === "drop" ? { priceWas: o.beforeUsd, priceDroppedAt: now } : { priceWas: null, priceDroppedAt: null }),
        },
      }),
    ]);
    tally[dir === "drop" ? "drops" : "rises"]++;
  }
  return tally;
}
