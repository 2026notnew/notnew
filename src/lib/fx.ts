import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getAccount } from "@/lib/prefs";
import { FALLBACK_RATES, viewerFor, type Rates, type Viewer } from "@/lib/money";

export const CURRENCY_COOKIE = "nn_currency";

export const getRates = cache(async (): Promise<Rates> => {
  const rows = await prisma.fxRate.findMany({ select: { currency: true, usdPer: true } });
  return rows.length ? Object.fromEntries(rows.map((r) => [r.currency, r.usdPer])) : FALLBACK_RATES;
});

/** The account's currency wins, then the cookie, then the browser language. */
export const getViewer = cache(async (): Promise<Viewer> => {
  const [jar, h, rates, account] = await Promise.all([cookies(), headers(), getRates(), getAccount()]);
  return viewerFor(account?.pref?.currency ?? jar.get(CURRENCY_COOKIE)?.value, h.get("accept-language"), rates);
});
