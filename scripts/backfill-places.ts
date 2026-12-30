/**
 * Where each find is: the seller's town or post code, and coordinates for
 * distance search. Plain fetching and pattern matching (src/lib/place.ts),
 * geocoding through the cached Nominatim lookup (src/lib/geocode.ts).
 *
 *   1. Marketplaces whose item pages show the seller's town
 *      (config/places.json listingHosts): read each item's page.
 *   2. Dealers: read the shop's home and contact pages once for its own
 *      address (ShopPlace), and give it to that shop's finds.
 *   3. Geocode every place still without coordinates.
 *
 * Finds and queue items both. A place typed by staff (location set, placeFrom
 * empty) is never overwritten. Incremental: run nightly.
 *
 *   tsx scripts/backfill-places.ts [--max-listings N] [--shops-only] [--dry-run]
 */
import { linked } from "../src/lib/member-listings";
import { prisma } from "@/lib/prisma";
import { placeFromListing, placeFromShopPage, placeFromUrl, type Place } from "@/lib/place";
import { geocodePlace } from "@/lib/geocode";
import { REFUSED, browserGet } from "@/lib/ingest/browser-fetch";
import CONFIG from "../config/places.json";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const num = (n: string, d: number) => {
  const i = args.indexOf(n);
  return i >= 0 ? Number(args[i + 1]) || d : d;
};
const DRY = flag("--dry-run");
const MAX_LISTINGS = num("--max-listings", 3000);
const SHOP_RECHECK_DAYS = 30;
const HOST_GAP_MS = 1500;
const PARALLEL_HOSTS = 6;

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
const listingHost = (h: string) => CONFIG.listingHosts.some((x) => h === x || h.endsWith(`.${x}`));
const marketplace = (h: string) => CONFIG.marketplaces.some((x) => h === x || h.endsWith(`.${x}`)) || /(^|\.)ebay\./.test(h);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
async function getPage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
    if (res.ok) return await res.text();
    if (!REFUSED.has(res.status)) return null;
  } catch {
    // fall through to the Chrome-like fetch
  }
  const b = await browserGet(url);
  return b && b.status >= 200 && b.status < 300 ? b.body : null;
}

type Row = { id: string; url: string; country: string | null; kind: "find" | "queue" };

async function rows(where: object): Promise<Row[]> {
  const [f, q] = await Promise.all([
    prisma.find.findMany({ where: { status: { in: ["APPROVED", "PENDING", "DRAFT"] }, ...where }, select: { id: true, url: true, country: true } }),
    prisma.queueItem.findMany({ where, select: { id: true, url: true, country: true } }),
  ]);
  return [...linked(f).map((r) => ({ ...r, kind: "find" as const })), ...q.map((r) => ({ ...r, kind: "queue" as const }))];
}

async function save(r: Row, data: { location?: string | null; postcode?: string | null; lat?: number | null; lng?: number | null; placeFrom: string | null }) {
  if (DRY) return;
  if (r.kind === "find") await prisma.find.update({ where: { id: r.id }, data });
  else await prisma.queueItem.update({ where: { id: r.id }, data });
}

/** Hosts in parallel, each host's pages one at a time with a gap. */
async function perHost<T extends { url: string }>(items: T[], each: (x: T) => Promise<void>) {
  const groups = new Map<string, T[]>();
  for (const x of items) groups.set(hostOf(x.url), [...(groups.get(hostOf(x.url)) ?? []), x]);
  const hosts = [...groups.keys()];
  const worker = async () => {
    for (let h = hosts.shift(); h !== undefined; h = hosts.shift()) {
      for (const x of groups.get(h)!) {
        await each(x);
        await sleep(HOST_GAP_MS);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_HOSTS }, worker));
}

/**
 * A site moved to listingHosts or marketplaces in the config was read as one
 * shop before, and all its finds got that address (2026-12-25: every
 * classiccars.com car in Ranger, GA). Take those back; only places this
 * script gave (placeFrom "shop") are touched.
 */
async function dropMarketplaceShops() {
  const wrong = (await rows({ placeFrom: "shop" })).filter((r) => listingHost(hostOf(r.url)) || marketplace(hostOf(r.url)));
  for (const r of wrong) await save(r, { location: null, postcode: null, lat: null, lng: null, placeFrom: null });
  if (wrong.length) console.log(`Shop addresses taken back from marketplace finds: ${wrong.length}`);
}

async function listings() {
  const todo = (await rows({ placeFrom: null, location: null })).filter((r) => listingHost(hostOf(r.url))).slice(0, MAX_LISTINGS);
  const byHost: Record<string, { tried: number; found: number }> = {};
  await perHost(todo, async (r) => {
    const h = hostOf(r.url);
    const s = (byHost[h] ??= { tried: 0, found: 0 });
    s.tried++;
    let p = placeFromUrl(r.url);
    if (!p) {
      const html = await getPage(r.url);
      if (html === null) return; // unreachable: try again another night
      p = placeFromListing(html, r.url);
    }
    if (p) s.found++;
    await save(r, p ? { location: p.location, postcode: p.postcode, lat: p.lat, lng: p.lng, placeFrom: "listing" } : { placeFrom: "none" });
  });
  console.log(`Item pages read: ${todo.length}`);
  for (const [h, s] of Object.entries(byHost).sort((a, b) => b[1].tried - a[1].tried)) console.log(`  ${h}: ${s.found} of ${s.tried} say where`);
}

async function shops() {
  const all = await rows({ OR: [{ placeFrom: null, location: null }, { placeFrom: "shop" }] });
  const hosts = new Map<string, { country: Map<string, number>; sample: string }>();
  for (const r of all) {
    const h = hostOf(r.url);
    if (!h || listingHost(h) || marketplace(h)) continue;
    const e = hosts.get(h) ?? { country: new Map(), sample: r.url };
    if (r.country) e.country.set(r.country, (e.country.get(r.country) ?? 0) + 1);
    hosts.set(h, e);
  }
  const fresh = new Date(Date.now() - SHOP_RECHECK_DAYS * 864e5);
  const known = new Set((await prisma.shopPlace.findMany({ where: { checkedAt: { gte: fresh } }, select: { host: true } })).map((s) => s.host));
  const todo = [...hosts].filter(([h]) => !known.has(h)).map(([h, e]) => ({
    host: h,
    url: `https://${h}/`,
    sample: e.sample,
    country: [...e.country].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  }));
  let found = 0;
  await perHost(todo, async (s) => {
    let p: Place | null = null;
    let page: string | null = null;
    for (const path of [...CONFIG.shopPages, s.sample]) {
      const url = path.startsWith("http") ? path : `https://${s.host}${path}`;
      const html = await getPage(url);
      if (html) p = path.startsWith("http") ? placeFromListing(html, url) : placeFromShopPage(html, s.country);
      if (p) {
        page = url;
        break;
      }
      await sleep(HOST_GAP_MS);
    }
    if (p) found++;
    if (!DRY)
      await prisma.shopPlace.upsert({
        where: { host: s.host },
        create: { host: s.host, ...(p ? { location: p.location, postcode: p.postcode, country: p.country ?? s.country, lat: p.lat, lng: p.lng } : {}), page },
        update: { ...(p ? { location: p.location, postcode: p.postcode, country: p.country ?? s.country, lat: p.lat, lng: p.lng } : {}), page, checkedAt: new Date() },
      });
    console.log(`  shop ${s.host}: ${p ? [p.location, p.postcode].filter(Boolean).join(" ") : "no address found"}`);
  });
  console.log(`Shops read: ${todo.length}, address found for ${found}`);
}

async function geocode() {
  for (const s of await prisma.shopPlace.findMany({ where: { lat: null, OR: [{ location: { not: null } }, { postcode: { not: null } }] } })) {
    const g = await geocodePlace(s).catch(() => null);
    if (g && !DRY) await prisma.shopPlace.update({ where: { host: s.host }, data: { lat: g.lat, lng: g.lng } });
  }
  // Shop addresses onto their finds.
  const shopsByHost = new Map((await prisma.shopPlace.findMany({ where: { lat: { not: null } } })).map((s) => [s.host, s]));
  let fromShop = 0;
  for (const r of await rows({ OR: [{ placeFrom: null, location: null }, { placeFrom: "shop" }] })) {
    const h = hostOf(r.url);
    const s = shopsByHost.get(h);
    if (!s || listingHost(h) || marketplace(h)) continue;
    fromShop++;
    await save(r, { location: s.location, postcode: s.postcode, lat: s.lat, lng: s.lng, placeFrom: "shop" });
  }
  // Item places without a map pin of their own.
  const need = async () => {
    const sel = { id: true, url: true, country: true, location: true, postcode: true } as const;
    const w = { lat: null, placeFrom: "listing" };
    const [f, q] = await Promise.all([prisma.find.findMany({ where: w, select: sel }), prisma.queueItem.findMany({ where: w, select: sel })]);
    return [...linked(f).map((r) => ({ ...r, kind: "find" as const })), ...q.map((r) => ({ ...r, kind: "queue" as const }))];
  };
  let pinned = 0;
  let missed = 0;
  for (const r of await need()) {
    const hc = hostOf(r.url).match(/\.(no|fi|de|nl|be|ch|dk|se|fr|it|es|at)$/)?.[1]?.toUpperCase();
    const g = await geocodePlace({ country: r.country ?? hc ?? null, postcode: r.postcode, location: r.location }).catch(() => null);
    if (!g) {
      missed++;
      continue;
    }
    pinned++;
    await save(r, { lat: g.lat, lng: g.lng, placeFrom: "listing" });
  }
  console.log(`Shop addresses given to ${fromShop} finds and queue items; item places pinned ${pinned}, not found ${missed}`);
}

async function main() {
  const t = Date.now();
  await dropMarketplaceShops();
  if (!flag("--shops-only")) await listings();
  await shops();
  await geocode();
  const [located, total] = await Promise.all([
    prisma.find.count({ where: { status: "APPROVED", lat: { not: null } } }),
    prisma.find.count({ where: { status: "APPROVED" } }),
  ]);
  console.log(`Approved finds with a map position: ${located} of ${total}. ${Math.round((Date.now() - t) / 1000)}s${DRY ? " (dry run)" : ""}`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
