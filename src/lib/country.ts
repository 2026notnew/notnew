/**
 * Country of origin for a listing: an ISO 3166-1 alpha-2 code ("GB", "JP").
 * The flag and the name are derived from the code (regional-indicator emoji,
 * Intl.DisplayNames), so the database stores only the code.
 *
 * A listing is "international" when its country is known and isn't HOME.
 * Unknown stays unknown (no flag) rather than guessing US.
 */

export const HOME_COUNTRY = "US";

const ISO = /^[A-Z]{2}$/;

export function normalizeCountry(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const c = code.trim().toUpperCase();
  if (c === "UK") return "GB";
  return ISO.test(c) && countryName(c) !== c ? c : null;
}

export function isInternational(code: string | null | undefined): boolean {
  return !!code && code !== HOME_COUNTRY;
}

export function flagEmoji(code: string): string {
  return String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
export function countryName(code: string): string {
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

// Country-code domains only; .com, .co, .io, .eu and the like say nothing.
const TLD: Record<string, string> = {
  uk: "GB", de: "DE", fr: "FR", it: "IT", nl: "NL", be: "BE", se: "SE", dk: "DK", no: "NO", fi: "FI",
  es: "ES", pt: "PT", at: "AT", ch: "CH", ie: "IE", pl: "PL", cz: "CZ", hu: "HU", gr: "GR",
  jp: "JP", au: "AU", nz: "NZ", ca: "CA", mx: "MX", br: "BR", ar: "AR", za: "ZA", kr: "KR", hk: "HK", sg: "SG",
};

export function countryFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const tld = new URL(url).hostname.toLowerCase().split(".").pop() ?? "";
    return TLD[tld] ?? null;
  } catch {
    return null;
  }
}

// Only currencies used by one country; EUR and USD are spent in too many places.
const CURRENCY: Record<string, string> = {
  GBP: "GB", JPY: "JP", AUD: "AU", CAD: "CA", CHF: "CH", SEK: "SE", DKK: "DK", NOK: "NO", NZD: "NZ",
};

export function countryFromCurrency(currency: string | null | undefined): string | null {
  return currency ? (CURRENCY[currency.toUpperCase()] ?? null) : null;
}

const PLACE_WORDS: [RegExp, string][] = [
  [/\b(uk|u\.k\.|england|scotland|wales|london|united kingdom|great britain)\b/i, "GB"],
  [/\b(usa|u\.s\.a?\.?|united states)\b/i, "US"],
  [/,\s*(A[KLRZ]|C[AOT]|DC|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b/, "US"],
];

/** "Paris, France", "London, UK", "Austin, TX" -> code; null if it doesn't say. */
export function countryFromPlace(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const [re, code] of PLACE_WORDS) if (re.test(text)) return code;
  const last = text.split(/[,/·-]/).pop()!.trim();
  const code = normalizeCountry(last);
  if (code) return code;
  for (const c of Object.values(TLD)) if (new RegExp(`\\b${countryName(c)}\\b`, "i").test(text)) return c;
  return null;
}

/**
 * Best guess, most specific first: what the listing itself says, then the
 * shop's known base, then a place name, the site's country domain, and last
 * a single-country currency.
 */
export function inferCountry(from: {
  given?: unknown;
  shop?: string | null;
  place?: string | null;
  url?: string | null;
  currency?: string | null;
}): string | null {
  return (
    normalizeCountry(from.given) ??
    normalizeCountry(from.shop) ??
    countryFromPlace(from.place) ??
    countryFromUrl(from.url) ??
    countryFromCurrency(from.currency)
  );
}

const SHORT: Record<string, string> = { US: "USA", GB: "UK", AE: "UAE" };

/** "Japan", "UK", "USA": short enough for a thumbnail badge. */
export function shortCountryName(code: string): string {
  return SHORT[code.toUpperCase()] ?? countryName(code);
}

/**
 * Where an item is, for badges and the find page: the listing's own place
 * when it has one, else the country. Null when neither is known. `abroad` is
 * relative to the viewer's country, not the site's.
 */
export function itemPlace(
  find: { country: string | null; location: string | null },
  viewerCountry: string,
): { flag: string | null; short: string; full: string; abroad: boolean } | null {
  const code = find.country;
  const place = find.location?.trim() || null;
  if (!code && !place) return null;
  const name = code ? countryName(code) : null;
  const full = place && name && !place.toLowerCase().includes(name.toLowerCase()) ? `${place}, ${name}` : (place ?? name!);
  const shortText = place ? (place.length > 22 ? `${place.slice(0, 21)}…` : place) : shortCountryName(code!);
  return { flag: code ? flagEmoji(code) : null, short: shortText, full, abroad: !!code && code !== viewerCountry.toUpperCase() };
}
