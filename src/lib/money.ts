/**
 * Prices in the viewer's currency, with the seller's asking price alongside.
 * Pure: rates come in as a table of dollars per unit (FxRate, refreshed nightly
 * from the ECB), so this runs the same on the server, in scripts and in tests.
 */

export type Rates = Record<string, number>;
export type Viewer = { currency: string; locale: string; country: string };

export const HOME_CURRENCY = "USD";
/** Used only until the first nightly refresh has filled FxRate. */
export const FALLBACK_RATES: Rates = { USD: 1, EUR: 1.08, GBP: 1.27 };

const EURO = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK MC SM VA AD ME XK";
const BY_COUNTRY: Record<string, string> = {
  ...Object.fromEntries(EURO.split(" ").map((c) => [c, "EUR"])),
  US: "USD", PR: "USD", GB: "GBP", IM: "GBP", JE: "GBP", GG: "GBP", CA: "CAD", AU: "AUD",
  NZ: "NZD", JP: "JPY", CH: "CHF", LI: "CHF", SE: "SEK", DK: "DKK", NO: "NOK", IS: "ISK",
  CZ: "CZK", PL: "PLN", HU: "HUF", RO: "RON", TR: "TRY", MX: "MXN", BR: "BRL", CN: "CNY",
  HK: "HKD", SG: "SGD", KR: "KRW", IN: "INR", IL: "ILS", ZA: "ZAR", TH: "THB", MY: "MYR",
  PH: "PHP", ID: "IDR",
};

export function currencyForCountry(country: string | null | undefined, rates: Rates): string | null {
  const c = BY_COUNTRY[(country ?? "").toUpperCase()];
  return c && rates[c] ? c : null;
}

export function normalizeCurrency(code: unknown, rates: Rates): string | null {
  const c = typeof code === "string" ? code.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(c) && rates[c] ? c : null;
}

/**
 * Who's looking: a currency they picked (cookie) wins, else the region of their
 * browser language ("en-GB" -> GBP, "de" -> DE -> EUR), else dollars. The
 * locale is their first browser language, so numbers read the way they expect.
 */
export function viewerFor(
  picked: string | null | undefined,
  acceptLanguage: string | null | undefined,
  rates: Rates,
): Viewer {
  let locale = "en-US";
  let region: string | null = null;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const tag = part.split(";")[0].trim();
    if (!tag || tag === "*") continue;
    try {
      const loc = new Intl.Locale(tag);
      locale = loc.toString();
      region = loc.region ?? loc.maximize().region ?? null;
      break;
    } catch {
      continue;
    }
  }
  const currency =
    normalizeCurrency(picked, rates) ?? currencyForCountry(region, rates) ?? HOME_CURRENCY;
  return { currency, locale, country: region ?? "US" };
}

export function convert(amount: number, from: string, to: string, rates: Rates): number | null {
  const f = rates[from.toUpperCase()];
  const t = rates[to.toUpperCase()];
  return f && t ? (amount * f) / t : null;
}

export function formatMoney(amount: number, currency: string, locale = "en-US"): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${Math.round(amount).toLocaleString("en-US")} ${currency}`;
  }
}

export type PriceInput = {
  price: number | null; // dollars
  priceAmount?: number | null;
  priceCurrency?: string | null;
};

/**
 * { main: "$445", asked: "£350" } for a UK listing seen from the US;
 * asked is null when the seller's currency is the viewer's own.
 */
export function displayPrice(
  p: PriceInput,
  viewer: Viewer,
  rates: Rates,
): { main: string; asked: string | null } | null {
  const native =
    p.priceAmount != null && p.priceCurrency
      ? { amount: p.priceAmount, currency: p.priceCurrency.toUpperCase() }
      : p.price != null
        ? { amount: p.price, currency: HOME_CURRENCY }
        : null;
  if (!native) return null;
  const asked = formatMoney(native.amount, native.currency, viewer.locale);
  if (native.currency === viewer.currency) return { main: asked, asked: null };
  const mine = convert(native.amount, native.currency, viewer.currency, rates);
  if (mine == null) return { main: asked, asked: null };
  return { main: formatMoney(mine, viewer.currency, viewer.locale), asked };
}

/** Dollars per unit from the ECB daily XML, whose rates are units per euro. */
export function ratesFromEcb(xml: string): Rates {
  const perEuro: Record<string, number> = { EUR: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    perEuro[m[1]] = Number(m[2]);
  }
  const usd = perEuro.USD;
  if (!usd) return {};
  const out: Rates = {};
  for (const [c, r] of Object.entries(perEuro)) if (r > 0) out[c] = usd / r;
  out.USD = 1;
  return out;
}

// Longest first, so "CA$" wins over "$". A bare "$" means the shop's own
// dollar (CAD, AUD...) when its rule says so, else US dollars.
const SYMBOLS: [string, string][] = [
  ["US$", "USD"], ["CA$", "CAD"], ["C$", "CAD"], ["AU$", "AUD"], ["A$", "AUD"], ["NZ$", "NZD"],
  ["HK$", "HKD"], ["S$", "SGD"], ["£", "GBP"], ["€", "EUR"], ["¥", "JPY"], ["₹", "INR"], ["₩", "KRW"],
];
const DOLLARS = new Set(["USD", "CAD", "AUD", "NZD", "HKD", "SGD", "MXN"]);
const CODES = /\b(USD|GBP|EUR|CAD|AUD|NZD|JPY|CHF|SEK|DKK|NOK|ISK|CZK|PLN|HUF|RON|TRY|MXN|BRL|CNY|HKD|SGD|KRW|INR|ILS|ZAR|THB|MYR|PHP|IDR)\b/;

/** "£1,250", "1.250,00 €", "EUR 900", "CA$600", 450 -> amount and currency. */
export function parsePrice(
  raw: unknown,
  fallbackCurrency = "USD",
): { amount: number; currency: string; text: string } | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return { amount: raw, currency: fallbackCurrency, text: String(raw) };
  }
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  const upper = text.toUpperCase();
  const code = upper.match(CODES)?.[1];
  const sym = SYMBOLS.find(([s]) => upper.includes(s))?.[1];
  const currency =
    code ?? sym ?? (text.includes("$") ? (DOLLARS.has(fallbackCurrency) ? fallbackCurrency : "USD") : fallbackCurrency);
  const num = text.match(/\d[\d.,\s]*/)?.[0].replace(/\s/g, "");
  if (!num) return null;
  // The last separator followed by one or two digits is the decimal point
  // ("219.7" is 219.70, not 2,197); thousands groups always have three.
  const dec = num.match(/[.,](\d{1,2})$/);
  const whole = (dec ? num.slice(0, -1 - dec[1].length) : num).replace(/[.,]/g, "");
  const amount = Number(dec ? `${whole}.${dec[1]}` : whole);
  return Number.isFinite(amount) && amount > 0 ? { amount, currency, text } : null;
}
