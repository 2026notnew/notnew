/**
 * Nightly shop feeds: new listings from shops' own product feeds, written as a
 * finds file for scripts/import-finds.ts (which queues them as AUTOMATED and
 * skips anything already known). Plain HTTP and string rules; no AI anywhere.
 *
 * Shopify shops: /products.json, newest first. Polite by design: one request at
 * a time across all shops (Shopify rate-limits per IP, not per store), a pause
 * between requests (longer if robots.txt asks), one retry after a 429 waiting
 * what Retry-After says, robots.txt obeyed, a shop dropped for the night after
 * repeated blocks, and the whole run stopped if several shops block in a row.
 *
 * eBay Browse and Etsy Open API run only when their keys are set; otherwise
 * the log says which keys are missing.
 *
 * Shops and limits: config/feed-shops.json.
 * Usage: npx tsx scripts/feed-shops.ts [--out DIR] [--dry-run] [--only host]
 */
import { linked } from "../src/lib/member-listings";
import dotenv from "dotenv";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isAllowed, parseRobots, type Robots } from "../src/lib/feeds/robots";
import {
  externalIdOf,
  isBlock,
  isRecent,
  marketplaceStatus,
  newestFirst,
  productToItem,
  retryAfterMs,
  type FeedShop,
  type InboxItem,
  type ShopifyProduct,
} from "../src/lib/feeds/shopify";
import { isAuctionLot, liveLotHandles } from "../src/lib/ingest/listing-status";
import { moderate } from "../src/lib/sourcing/moderate";
import { parsePrice } from "../src/lib/money";
import { recordPrices, type Observed } from "../src/lib/price-history";
dotenv.config({ path: ".env.local" });

type Config = {
  userAgent: string;
  pauseMs: number;
  retry429DefaultMs: number;
  retry429MaxMs: number;
  blocksBeforeStoppingShop: number;
  blockedShopsBeforeStoppingRun: number;
  maxAgeDays: number;
  maxPages: number;
  maxNewPerShop: number;
  minPriceUsd: number;
  shopify: FeedShop[];
  marketplaces: Record<string, { needs: string[]; what: string }>;
};

const CFG: Config = JSON.parse(readFileSync(join(__dirname, "..", "config", "feed-shops.json"), "utf8"));
const USD_PER: Record<string, number> = JSON.parse(
  readFileSync(join(__dirname, "..", "config", "import-finds.json"), "utf8"),
).usdPer;
const PAGE_SIZE = 250;
const TIMEOUT_MS = 20_000;
const MAX_CRAWL_DELAY_MS = 30_000;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const OUT = opt("--out") ?? join(homedir(), "notnew-server", "inbox-feeds");
const ONLY = opt("--only");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let lastRequestAt = 0;

type Got = { status: number; body: string; retryAfter: string | null } | null;

/** One request, spaced at least `pause` after the previous one anywhere in the run. */
async function fetchSpaced(url: string, pause: number, accept: string): Promise<Got> {
  const wait = lastRequestAt + pause - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": CFG.userAgent, Accept: accept },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, body: await res.text(), retryAfter: res.headers.get("retry-after") };
  } catch {
    return null;
  }
}

/** GET with one retry after a 429. */
async function politeGet(url: string, pause: number, accept: string): Promise<Got> {
  const first = await fetchSpaced(url, pause, accept);
  if (first?.status !== 429) return first;
  const ms = retryAfterMs(first.retryAfter, new Date(), CFG.retry429DefaultMs, CFG.retry429MaxMs);
  console.log(`    429, waiting ${Math.round(ms / 1000)}s as asked`);
  await sleep(ms);
  return fetchSpaced(url, pause, accept);
}

type ShopResult = {
  shop: string;
  outcome: "ok" | "blocked" | "robots" | "error" | "skipped";
  detail: string;
  seen: number;
  recent: number;
  known: number;
  skipped: Record<string, number>;
  items: InboxItem[];
  // Prices of listings already on the site, to catch price changes.
  knownPrices?: { url: string; price: string | null }[];
};

async function readShop(shop: FeedShop, isKnown: (url: string) => boolean): Promise<ShopResult> {
  const r: ShopResult = { shop: shop.name, outcome: "ok", detail: "", seen: 0, recent: 0, known: 0, skipped: {}, items: [] };
  const base = `https://${shop.host}`;
  let blocks = 0;
  let liveLots: Set<string> | null | undefined;

  // robots.txt: 4xx means no rules; a block or 5xx means stay away tonight.
  const rob = await politeGet(`${base}/robots.txt`, CFG.pauseMs, "text/plain");
  let robots: Robots = { rules: [], crawlDelaySec: null };
  if (!rob) return { ...r, outcome: "error", detail: "robots.txt: no response" };
  if (isBlock(rob.status, rob.body) || rob.status >= 500) return { ...r, outcome: "blocked", detail: `robots.txt ${rob.status}` };
  if (rob.status < 400) robots = parseRobots(rob.body, CFG.userAgent);
  const pause = Math.max(CFG.pauseMs, Math.min((robots.crawlDelaySec ?? 0) * 1000, MAX_CRAWL_DELAY_MS));

  const now = new Date();
  const maxPages = shop.maxPages ?? CFG.maxPages;
  for (let page = 1; page <= maxPages; page++) {
    const path = `/products.json?limit=${PAGE_SIZE}&page=${page}`;
    if (!isAllowed(robots, path)) return { ...r, outcome: "robots", detail: `robots.txt disallows ${path}` };
    const got = await politeGet(`${base}${path}`, pause, "application/json");
    if (!got) return { ...r, outcome: r.items.length ? "ok" : "error", detail: `page ${page}: no response` };
    if (isBlock(got.status, got.body)) {
      blocks++;
      if (blocks >= CFG.blocksBeforeStoppingShop || page === 1) {
        return { ...r, outcome: "blocked", detail: `products.json page ${page}: ${got.status}` };
      }
      continue;
    }
    if (got.status !== 200) return { ...r, outcome: page === 1 ? "error" : "ok", detail: `products.json page ${page}: ${got.status}` };
    let products: ShopifyProduct[];
    try {
      products = (JSON.parse(got.body) as { products?: ShopifyProduct[] }).products ?? [];
    } catch {
      return { ...r, outcome: page === 1 ? "error" : "ok", detail: `page ${page}: not JSON (not a Shopify feed?)` };
    }
    r.seen += products.length;
    // Auction lots stay "available" after bidding closes: only ones on the shop's live-auctions list are imported.
    if (liveLots === undefined && products.some(isAuctionLot)) {
      const lg = await politeGet(`${base}/collections/live-auctions/products.json?limit=250`, pause, "application/json");
      let parsed: unknown = null;
      try { parsed = lg && !isBlock(lg.status, lg.body) ? JSON.parse(lg.body) : null; } catch { /* unreadable */ }
      liveLots = liveLotHandles(lg?.status ?? 0, parsed);
    }
    const recent = newestFirst(products).filter((p) => isRecent(p, now, CFG.maxAgeDays));
    r.recent += recent.length;
    for (const p of recent) {
      if (r.items.length >= (shop.maxNewPerNight ?? CFG.maxNewPerShop)) break;
      const res = productToItem(p, { ...shop, minPriceUsd: shop.minPriceUsd ?? CFG.minPriceUsd }, USD_PER, liveLots ?? null);
      if ("skip" in res) {
        r.skipped[res.skip] = (r.skipped[res.skip] ?? 0) + 1;
        continue;
      }
      // config/moderation-rules.json block rules; the importer checks again, with review rules.
      const ruled = moderate({ title: res.item.title, note: res.item.note, url: res.item.url, shop: shop.name, imageUrl: res.item.imageUrl });
      if (ruled?.action === "block") {
        r.skipped[`rule ${ruled.ruleId}`] = (r.skipped[`rule ${ruled.ruleId}`] ?? 0) + 1;
        continue;
      }
      if (isKnown(res.item.url)) {
        r.known++;
        (r.knownPrices ??= []).push({ url: res.item.url, price: typeof res.item.price === "string" ? res.item.price : null });
        continue;
      }
      r.items.push(res.item);
    }
    // Newest first: once a page holds anything too old, later pages are older still.
    if (products.length < PAGE_SIZE || recent.length < products.length) break;
    if (r.items.length >= (shop.maxNewPerNight ?? CFG.maxNewPerShop)) break;
  }
  return r;
}

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const started = new Date();
  console.log(`${started.toISOString()} shop feeds${dryRun ? " (dry run)" : ""}`);

  for (const m of marketplaceStatus(CFG.marketplaces, process.env)) {
    console.log(m.ready ? `  ${m.name}: keys set, but this feed is not built yet` : `  ${m.name}: skipped, needs ${m.missing.join(" + ")} — ${m.what}`);
  }

  const shops = CFG.shopify.filter((s) => !ONLY || s.host === ONLY);
  // Everything already queued or published from these hosts, keyed like the importer.
  const hosts = shops.map((s) => s.host);
  const [queued, finds] = await Promise.all([
    prisma.queueItem.findMany({
      where: { OR: hosts.map((h) => ({ externalId: { startsWith: h.replace(/^www\./, "") } })) },
      select: { externalId: true },
    }),
    prisma.find.findMany({
      where: { OR: hosts.map((h) => ({ url: { contains: h.replace(/^www\./, "") } })) },
      select: { id: true, url: true, price: true, priceAmount: true, priceCurrency: true, createdAt: true },
    }),
  ]);
  const findByKey = new Map<string, (typeof finds)[number]>();
  for (const f of linked(finds)) {
    try {
      findByKey.set(externalIdOf(f.url), f);
    } catch {}
  }
  const prices = { drops: 0, rises: 0 };
  const known = new Set<string>(queued.map((q) => externalIdOf(`https://${q.externalId}`)));
  for (const f of linked(finds)) {
    try {
      known.add(externalIdOf(f.url));
    } catch {}
  }
  const isKnown = (url: string) => known.has(externalIdOf(url));

  const results: ShopResult[] = [];
  let blockedInARow = 0;
  for (const shop of shops) {
    if (blockedInARow >= CFG.blockedShopsBeforeStoppingRun) {
      results.push({ shop: shop.name, outcome: "skipped", detail: "run stopped: shops blocking in a row", seen: 0, recent: 0, known: 0, skipped: {}, items: [] });
      continue;
    }
    console.log(`  ${shop.name} (${shop.host})`);
    const r = await readShop(shop, isKnown);
    blockedInARow = r.outcome === "blocked" ? blockedInARow + 1 : 0;
    results.push(r);
    if (r.knownPrices?.length && !dryRun) {
      const seen: Observed[] = [];
      for (const k of r.knownPrices) {
        const f = findByKey.get(externalIdOf(k.url));
        const after = parsePrice(k.price, shop.currency);
        if (!f || !after) continue;
        const amount = f.priceAmount ?? f.price;
        if (amount == null) continue;
        seen.push({ findId: f.id, createdAt: f.createdAt, before: { amount, currency: f.priceCurrency ?? "USD" }, beforeUsd: f.price, after });
      }
      const t = await recordPrices(prisma, seen, USD_PER);
      prices.drops += t.drops;
      prices.rises += t.rises;
      if (t.drops || t.rises) console.log(`    prices: ${t.drops} dropped, ${t.rises} went up`);
    }
    const skips = Object.entries(r.skipped).map(([k, n]) => `${n} ${k}`).join(", ");
    console.log(
      `    ${r.outcome}${r.detail ? ` (${r.detail})` : ""}: ${r.seen} listed, ${r.recent} in the last ${CFG.maxAgeDays} days, ` +
        `${r.known} already known${skips ? `, left out ${skips}` : ""} -> ${r.items.length} new`,
    );
  }

  const items = results.flatMap((r) => r.items);
  console.log(
    `  total: ${items.length} new from ${results.filter((r) => r.items.length).length} shops; ` +
      `blocked ${results.filter((r) => r.outcome === "blocked").length}, robots ${results.filter((r) => r.outcome === "robots").length}, ` +
      `errors ${results.filter((r) => r.outcome === "error").length}, not tried ${results.filter((r) => r.outcome === "skipped").length}`,
  );
  console.log(`  price changes on listed finds: ${prices.drops} dropped, ${prices.rises} went up`);
  if (items.length && !dryRun) {
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `finds-feeds-${started.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify(items, null, 2) + "\n");
    console.log(`  wrote ${file}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
