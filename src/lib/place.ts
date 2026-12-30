/**
 * Where an item is, read from page HTML: the town and post code, and
 * coordinates when the page itself carries them. Plain pattern matching,
 * no network. Two readers:
 *
 *   placeFromListing: one item's page. Marketplaces (finn.no, kleinanzeigen,
 *   marktplaats…) show the seller's town per item.
 *   placeFromShopPage: a dealer's home or contact page, for its own address.
 */

export type Place = {
  location: string | null;
  postcode: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
};

const blank: Place = { location: null, postcode: null, country: null, lat: null, lng: null };

function decode(s: string): string {
  return s
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#8203;?|​/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const tidy = (s: string | null | undefined) => {
  const t = s ? decode(s).replace(/^[,\s-]+|[,\s-]+$/g, "") : "";
  return t && t.length <= 80 ? t : null;
};

function place(p: Partial<Place>): Place | null {
  const out = { ...blank, ...p, location: tidy(p.location), postcode: tidy(p.postcode)?.toUpperCase() ?? null };
  if (out.lat !== null && (!Number.isFinite(out.lat) || Math.abs(out.lat) > 90)) out.lat = out.lng = null;
  if (out.lng !== null && (!Number.isFinite(out.lng) || Math.abs(out.lng) > 180)) out.lat = out.lng = null;
  return out.location || out.postcode || out.lat !== null ? out : null;
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** Site-specific readers for marketplaces whose pages say where each item is. */
const SITES: Record<string, (html: string) => Place | null> = {
  // Schibsted (finn.no, tori.fi): the ad's JSON has postcode, town and a map pin.
  "finn.no": schibsted("NO"),
  "tori.fi": schibsted("FI"),
  "kleinanzeigen.de": (h) => {
    const m = h.match(/id="viewad-locality"[^>]*>\s*([^<]+)</);
    const loc = m && decode(m[1]).match(/^(\d{5})\s+(.+)$/);
    if (!loc) return null;
    return place({ postcode: loc[1], location: loc[2].split(" - ")[0], country: "DE" });
  },
  // Adevinta (marktplaats.nl, 2dehands.be): a town, or "isOnCountryLevel" when the seller ships nationwide.
  "marktplaats.nl": adevinta,
  "2dehands.be": adevinta,
  "chairish.com": (h) => {
    const m = h.match(/Ships from ([^<]{3,80})</);
    return m ? place({ location: m[1] }) : null;
  },
};

function schibsted(country: string) {
  return (h: string): Place | null => {
    const j = h.replace(/\\"/g, '"');
    const pc = j.match(/"postalCode":"(\d{3,6})","postalName":"([^"]+)"/);
    const pos = j.match(/"location":\{"position":\{"lat":(-?[\d.]+),"lng":(-?[\d.]+)/);
    if (!pc && !pos) return null;
    return place({
      postcode: pc?.[1] ?? null,
      location: pc ? decode(pc[2]).split(",")[0] : null,
      country,
      lat: pos ? Number(pos[1]) : null,
      lng: pos ? Number(pos[2]) : null,
    });
  };
}

function adevinta(h: string): Place | null {
  const m = h.match(/"location":\{"isAbroad":(?:true|false),"cityName":"([^"]+)"(?:,"countryName":"[^"]*")?(?:,"isOnCountryLevel":false)?(?:,"countryAbbreviation":"([A-Z]{2})")?/);
  return m ? place({ location: m[1], country: m[2] ?? null }) : null;
}

type LdAddress = { addressLocality?: unknown; postalCode?: unknown; addressRegion?: unknown; addressCountry?: unknown };

function ldAddresses(html: string): LdAddress[] {
  const out: LdAddress[] = [];
  const walk = (n: unknown, depth: number) => {
    if (!n || typeof n !== "object" || depth > 6) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, depth + 1));
    const o = n as Record<string, unknown>;
    if (o.address && typeof o.address === "object" && !Array.isArray(o.address)) out.push(o.address as LdAddress);
    for (const [k, v] of Object.entries(o)) if (k !== "address") walk(v, depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1]), 0);
    } catch {
      // malformed JSON-LD
    }
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null);
const countryOf = (v: unknown) => {
  const s = typeof v === "object" && v ? str((v as { name?: unknown }).name) : str(v);
  return s && /^[A-Za-z]{2}$/.test(s.trim()) ? s.trim().toUpperCase().replace("UK", "GB") : null;
};

function fromLd(html: string): Place | null {
  for (const a of ldAddresses(html)) {
    const town = str(a.addressLocality);
    const pc = str(a.postalCode);
    if (!town && !pc) continue;
    const region = str(a.addressRegion);
    return place({
      location: [town, region && region !== town ? region : null].filter(Boolean).join(", "),
      postcode: pc,
      country: countryOf(a.addressCountry),
    });
  }
  return null;
}

function fromMeta(html: string): Place | null {
  const loc = html.match(/<meta[^>]+(?:og:locality|business:contact_data:locality)[^>]+content=["']([^"']+)["']/i);
  if (!loc) return null;
  const pc = html.match(/<meta[^>]+(?:og:postal-code|business:contact_data:postal_code)[^>]+content=["']([^"']+)["']/i);
  return place({ location: loc[1].split(" - ")[0], postcode: pc?.[1] ?? null });
}

const US_STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district-of-columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new-hampshire": "NH", "new-jersey": "NJ",
  "new-mexico": "NM", "new-york": "NY", "north-carolina": "NC", "north-dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode-island": "RI", "south-carolina": "SC", "south-dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
  vermont: "VT", virginia: "VA", washington: "WA", "west-virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const FOR_SALE_IN = new RegExp(`-for-sale-in-(.+?)-(${[...Object.keys(US_STATES), ...Object.values(US_STATES)].join("|")})-(\\d{5})/?$`, "i");

/** A listing whose link already says where the item is, so its page needn't be read. */
export function placeFromUrl(url: string): Place | null {
  if (host(url) !== "classiccars.com") return null;
  const m = new URL(url).pathname.match(FOR_SALE_IN);
  if (!m) return null;
  const town = m[1].split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return place({ location: `${town}, ${US_STATES[m[2].toLowerCase()] ?? m[2].toUpperCase()}`, postcode: m[3], country: "US" });
}

export function placeFromListing(html: string, url: string): Place | null {
  const site = SITES[host(url)];
  if (site) return site(html);
  return fromLd(html) ?? fromMeta(html);
}

/** Visible text, scripts and styles dropped. */
export function pageText(html: string): string {
  return decode(
    html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, ", ")
      .replace(/<[^>]+>/g, " "),
  );
}

const UK_PC = /\b([A-Z]{1,2}\d[A-Z\d]?) ?(\d[A-Z]{2})\b/g;
const US_ADDR = /\b([A-Z][A-Za-z.' -]{1,30}),? (AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY) (\d{5})(?:-\d{4})?\b/g;
const AU_ADDR = /\b([A-Z][A-Za-z' -]{1,30}),? (NSW|VIC|QLD|SA|WA|TAS|ACT|NT|Victoria|New South Wales|Queensland) (\d{4})\b/g;
// Continental "1234 AB Town" (NL), "12345 Town" (DE/FR/IT/ES/FI), "1234 Town" (BE/CH/AT/DK/NO).
const EU_ADDR = /\b(\d{4} ?[A-Z]{2}|\d{4,5}) ([A-ZÀ-Ý][a-zà-ÿß'-]+(?: [A-ZÀ-Ý][a-zà-ÿß'-]+)?)\b/g;
// Each country's own shape, so a year isn't read as a post code (2026-12-25: "2021 December" for a Dutch shop, "2026 The Casa" for an Italian one).
const EU_PC: Record<string, RegExp> = {
  NL: /^\d{4} ?[A-Z]{2}$/,
  ...Object.fromEntries(["DE", "FR", "IT", "ES", "FI", "SE"].map((c) => [c, /^\d{5}$/])),
  ...Object.fromEntries(["BE", "CH", "AT", "DK", "NO"].map((c) => [c, /^\d{4}$/])),
};

// Four-digit countries have real codes that look like years (2000 Antwerpen, 1950 Sion), so there the word after it
// decides (2026-12-29: "2024 Next" for a Belgian shop, "1970 Reference" for an Austrian one).
const YEAR = /^(?:19|20)\d\d$/;
const NOT_A_TOWN =
  /^(?:Next|Previous|Reference|The|All|January|February|March|April|May|June|July|August|September|October|November|December|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember)\b/;

// A page rarely puts a comma between street and town, so the match starts in the street
// (2026-12-30: "Uintah Avenue Orlando", "Heidelberg Telefon").
const STREET =
  /^.*\S\s+(?:Street|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Highway|Hwy|Lane|Way|Trail|Ct|Plz)\b\.?\s*(?:[NSEW]\b\.?\s+|in\s+)?(?=[A-Z])/i;
const UNIT = /^.*\b(?:Suite|Ste|Unit)\.? [A-Z]\s+(?=[A-Z])/i;
// "Mead St Stratford" is a street, "Port St. Lucie" isn't.
const ST_STREET =
  /^.*\S\s+St\b\.?\s*(?!(?:Louis|Paul|Petersburg|Augustine|Charles|Joseph|Cloud|George|Clair|Clairsville|Lucie|Peter|Peters|Helena|Helens|Albans|John|Johns|Johnsbury|Johnsville|James|Mary|Marys|Simons|Francis|Francisville|Michael|Michaels|Leonard|Ignace|Martinville|Anthony|Matthews)\b)(?=[A-Z])/i;

function usTown(name: string, before: string): string {
  // Digits aren't part of the match, so "45th St Seattle" arrives as "St Seattle".
  let t = (/\d(?:st|nd|rd|th)\s*$/i.test(before) ? "1st " : "") + name.trim();
  for (const r of [STREET, ST_STREET, UNIT]) t = t.replace(r, "");
  return t.replace(/^1st /, "");
}

const PAGE_WORD =
  /^(?:The|Telefon|Telefoon|Tel|Phone|Mobil|Email|Mail|Kontakt|Contact|Route|Opening|Openingstijden|Öffnungszeiten|Klantenservice|Cash|Visit|Nederland|Netherlands|Deutschland|Germany)$/;

/** The value seen most often; ties go to the first seen. Footers repeat the shop's own address. */
function mostCommon<T>(xs: T[], key: (x: T) => string): T | null {
  const n = new Map<string, number>();
  let best: T | null = null;
  let bestN = 0;
  for (const x of xs) {
    const k = key(x);
    const c = (n.get(k) ?? 0) + 1;
    n.set(k, c);
    if (c > bestN) [best, bestN] = [x, c];
  }
  return best;
}

/**
 * A dealer's own address from its home or contact page: JSON-LD first, then
 * the postal-address shape of the shop's country in the visible text. The
 * country must be known, so a UK postcode isn't read off a Dutch page.
 */
export function placeFromShopPage(html: string, country: string | null): Place | null {
  const ld = fromLd(html);
  if (ld) return { ...ld, country: ld.country ?? country };
  const text = pageText(html);
  if (country === "GB" || country === "IE") {
    const pcs = [...text.matchAll(UK_PC)].map((m) => `${m[1]} ${m[2]}`);
    const pc = mostCommon(pcs, (x) => x);
    return pc ? place({ postcode: pc, country }) : null;
  }
  if (country === "US") {
    const a = mostCommon([...text.matchAll(US_ADDR)], (m) => m[3]);
    return a ? place({ location: `${usTown(a[1], text.slice(Math.max(0, a.index! - 10), a.index))}, ${a[2]}`, postcode: a[3], country }) : null;
  }
  if (country === "AU") {
    const a = mostCommon([...text.matchAll(AU_ADDR)], (m) => m[3]);
    return a ? place({ location: `${a[1].trim()}, ${a[2]}`, postcode: a[3], country }) : null;
  }
  const shape = country ? EU_PC[country] : undefined;
  if (shape) {
    // Only after a house number ("Grotestraat 1, 5142 GB Waalwijk"), so years and prices aren't read as post codes.
    const street = (m: RegExpMatchArray) => /[A-Za-zÀ-ÿ.]\s+\d{1,4}[a-zA-Z]?\s*,?\s*$/.test(text.slice(Math.max(0, m.index! - 40), m.index));
    const year = (m: RegExpMatchArray) => YEAR.test(m[1]) && NOT_A_TOWN.test(m[2]);
    const a = mostCommon([...text.matchAll(EU_ADDR)].filter((m) => shape.test(m[1]) && street(m) && !year(m)), (m) => m[1]);
    const town = a?.[2].split(" ").filter((w, i) => i === 0 || !PAGE_WORD.test(w)).join(" ");
    return a ? place({ location: town, postcode: a[1], country }) : null;
  }
  return null;
}

/** Cache key for a geocode, so "SK11 6AA" and "sk11 6aa" are asked once. */
export function geoKey(p: { country: string | null; postcode: string | null; location: string | null }): string {
  return [p.country ?? "", p.postcode ?? "", p.postcode ? "" : (p.location ?? "")].map((s) => s.trim().toLowerCase()).join("|");
}

const R_KM = 6371;
/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(h));
}

const UK_POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})?$/i;

/** A typed post code: which country and what to try, most precise first. */
export function postcodeOf(text: string, countryHint: string | null): { country: string; tries: string[] } | null {
  const t = text.trim().toUpperCase();
  const uk = t.match(UK_POSTCODE);
  if (uk && /\d/.test(t) && (countryHint === "GB" || countryHint === "IE" || uk[2])) {
    return { country: "gb", tries: uk[2] ? [`${uk[1]} ${uk[2]}`, uk[1]] : [uk[1]] };
  }
  if (/^\d{5}(-\d{4})?$/.test(t) && (!countryHint || countryHint === "US")) return { country: "us", tries: [t.slice(0, 5)] };
  if (/^\d{3,6}( ?[A-Z]{2})?$/.test(t) && countryHint) return { country: countryHint.toLowerCase(), tries: [t] };
  return null;
}
