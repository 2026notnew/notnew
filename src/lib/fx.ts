import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { FALLBACK_RATES, viewerFor, type Rates, type Viewer } from "@/lib/money";

export const CURRENCY_COOKIE = "nn_currency";

export const getRates = cache(async (): Promise<Rates> => {
  const rows = await prisma.fxRate.findMany({ select: { currency: true, usdPer: true } });
  return rows.length ? Object.fromEntries(rows.map((r) => [r.currency, r.usdPer])) : FALLBACK_RATES;
});

export const getViewer = cache(async (): Promise<Viewer> => {
  const [jar, h, rates] = await Promise.all([cookies(), headers(), getRates()]);
  return viewerFor(jar.get(CURRENCY_COOKIE)?.value, h.get("accept-language"), rates);
});
