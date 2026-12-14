import { prisma } from "@/lib/prisma";
import { geoKey, postcodeOf } from "@/lib/place";

/**
 * Town or post code to coordinates through OpenStreetMap's Nominatim, one
 * request a second as its usage policy asks, every answer (misses too) kept
 * in GeoCache so each place is asked once.
 */

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
const UA = "notnew-geocoder/0.1 (vintage listings site; dev)";
const GAP_MS = 1100;

let queue: Promise<unknown> = Promise.resolve();
let last = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

export type Geo = { lat: number; lng: number; label: string };

async function ask(params: Record<string, string>): Promise<Geo | null> {
  const u = new URL(ENDPOINT);
  for (const [k, v] of Object.entries({ format: "jsonv2", limit: "1", "accept-language": "en", ...params })) u.searchParams.set(k, v);
  return throttled(async () => {
    const res = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`nominatim ${res.status}`);
    const r = ((await res.json()) as { lat: string; lon: string; display_name: string }[])[0];
    return r ? { lat: Number(r.lat), lng: Number(r.lon), label: r.display_name } : null;
  });
}

async function cached(key: string, look: () => Promise<Geo | null>): Promise<Geo | null> {
  const hit = await prisma.geoCache.findUnique({ where: { key } });
  if (hit) return hit.lat !== null && hit.lng !== null ? { lat: hit.lat, lng: hit.lng, label: hit.label ?? "" } : null;
  const g = await look(); // a network error throws and caches nothing
  await prisma.geoCache.upsert({
    where: { key },
    create: { key, lat: g?.lat ?? null, lng: g?.lng ?? null, label: g?.label ?? null },
    update: {},
  });
  return g;
}

/** A listing's or a shop's place. Post code first; the town when there's none. */
export function geocodePlace(p: { country: string | null; postcode: string | null; location: string | null }): Promise<Geo | null> {
  if (!p.postcode && !p.location) return Promise.resolve(null);
  const cc: Record<string, string> = p.country ? { countrycodes: p.country.toLowerCase() } : {};
  return cached(geoKey(p), async () =>
    p.postcode
      ? ((await ask({ postalcode: p.postcode!, ...cc })) ?? (p.location ? ask({ q: p.location, ...cc }) : null))
      : ask({ q: p.location!, ...cc }),
  );
}

/** What a visitor typed in "Near": their own country first, then anywhere. */
export async function geocodeSearch(text: string, countryHint: string | null): Promise<Geo | null> {
  const q = text.trim().slice(0, 100);
  if (q.length < 2) return null;
  const key = `q|${(countryHint ?? "").toLowerCase()}|${q.toLowerCase()}`;
  return cached(key, async () => {
    const pc = postcodeOf(q, countryHint);
    if (pc) {
      // Full UK postcodes are patchy in OpenStreetMap; the district ("SK11") always resolves.
      for (const code of pc.tries) {
        const g = (await ask({ postalcode: code, countrycodes: pc.country })) ?? (await ask({ q: code, countrycodes: pc.country }));
        if (g) return g;
      }
      return null; // a post code never falls back to a worldwide text search
    }
    return (countryHint ? await ask({ q, countrycodes: countryHint.toLowerCase() }) : null) ?? ask({ q });
  });
}
