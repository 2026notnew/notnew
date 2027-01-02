import type { Find, SourceSite } from "@prisma/client";
import { STAFF_DISPLAY_NAME } from "@/lib/site";
import { prisma } from "@/lib/prisma";
import { snapshotOf } from "@/lib/find-snapshot";
import { getToken as getEbayToken } from "./ebay";
import { noteSourceHealth } from "./health";
import {
  classifyCraigslistPage,
  isBlocked,
  classifyEbayItem,
  classifyEtsyListing,
  classifyShopifyProduct,
  isAuctionLot,
  judgeAuctionLot,
  liveLotHandles,
  shopifySecondOpinion,
  classifyShopPage,
  ebayItemPath,
  etsyListingId,
  isShopifyPage,
  SHOPIFY_UNAVAILABLE,
  parseCraigslistUrl,
  parseSearchResults,
  pickRelisting,
  relistQuery,
  type SearchResult,
  type Verdict,
} from "./listing-status";
import { shopRulesFor, shopifyProductJs } from "./shop-checks";
import { photoIsDead } from "./dead-photo";
import { REFUSED, browserGet } from "./browser-fetch";
import { unwrapDoubledUrl } from "./find-url";
import { runSweep, type CheckResult, type SweepResult } from "./sweep";

/**
 * Listing checks: ask the source whether a find's listing is still up, and if
 * it isn't, mark the find SOLD (the "Too Late" banner) and keep the page.
 * Plain HTTP and the sources' own APIs; no AI anywhere in this loop.
 *
 *  - Craigslist: fetch the posting page (404 or Craigslist's removed text =
 *    gone). Before marking it, look for the same item relisted in that region
 *    and, on a strong match, point the find at the new posting instead.
 *  - eBay: Browse API item lookup.
 *  - Etsy: Open API v3 listing lookup (its "state").
 *  - Every other shop: fetch the listing page and read it with the generic
 *    rules in classifyShopPage (404/410, redirect off the listing, schema.org
 *    availability, WooCommerce stock status), plus small per-shop extras in
 *    shop-checks.ts (Shopify shops ask /products/<handle>.js instead).
 *
 * A block (403, 429, a block page, even one sent with a 404) is never "gone":
 * the find stays as it is and the block shows on Admin > Sources.
 *
 * Runs three ways: when someone clicks through to the listing (/go/<id>; the
 * click waits a moment for the answer), when someone views a find (at most once
 * per LISTING_VIEW_CHECK_MINUTES per find), and in the daily sweep from scripts/ingest.ts.
 */

const VIEW_WINDOW_MIN = Number(process.env.LISTING_VIEW_CHECK_MINUTES ?? 15);
const SWEEP_RECHECK_HOURS = Number(process.env.LISTING_RECHECK_HOURS ?? 20);
const SWEEP_MAX = Number(process.env.LISTING_SWEEP_MAX ?? 500);
const SWEEP_VIEWED_DAYS = Number(process.env.LISTING_SWEEP_VIEWED_DAYS ?? 14);

const BROWSER_UA = "Mozilla/5.0 (compatible; NotNewBot/1.0; +https://notnew.com)";
// Shop sites tend to serve bots a stripped page without the product data.
const SHOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const EBAY_API = "https://api.ebay.com";
const ETSY_API = "https://openapi.etsy.com/v3/application/listings";
const BOT_NAME = `${STAFF_DISPLAY_NAME} (listing check)`;

// Pause between requests to one source during the sweep. Craigslist has no
// API, so it gets the longest gap.
const SWEEP_GAP_MS: Partial<Record<SourceSite, number>> = {
  CRAIGSLIST: 2000,
  EBAY: 250,
  ETSY: 250,
  // Small shops: go gently. Shopify answers 429 quickly if asked too often.
  POSTERPLUS: 3000,
  ANALOGSHIFT: 3000,
};
const SHOP_GAP_MS = 1500;

// Facebook needs a login to see a listing, so it can't be checked.
// A member's own listing has no outside page to check.
const UNCHECKED_SOURCES: SourceSite[] = ["FACEBOOK", "MEMBER"];

/** A find known to have an outside link: member listings (url null) never get this far. */
type LinkedFind = Find & { url: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Can this find be checked at all? Seed and placeholder links can't. */
export function isCheckable<T extends Pick<Find, "sourceSite" | "url" | "externalId">>(f: T): f is T & { url: string } {
  if (f.url === null) return false;
  switch (f.sourceSite) {
    case "CRAIGSLIST":
      return !!parseCraigslistUrl(f.url);
    case "EBAY":
      return !!ebayItemPath(f.externalId, f.url);
    case "ETSY":
      return !!etsyListingId(f.externalId, f.url);
    default:
      if (UNCHECKED_SOURCES.includes(f.sourceSite)) return false;
      return /^https?:\/\//i.test(f.url) && !/(^|\.)facebook\.com\//i.test(f.url);
  }
}

async function request(
  url: string,
  init: { headers: Record<string, string>; timeoutMs?: number },
): Promise<{ status: number; body: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), init.timeoutMs ?? 8000);
  try {
    const res = await fetch(url, {
      headers: init.headers,
      signal: controller.signal,
      redirect: "follow",
    });
    const body = (await res.text()).slice(0, 600_000);
    return { status: res.status, body, finalUrl: res.url || url };
  } catch {
    return null; // network error or timeout: no verdict
  } finally {
    clearTimeout(timeout);
  }
}

function json(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

async function craigslistVerdict(find: LinkedFind): Promise<Verdict> {
  const res = await request(find.url, {
    headers: { "User-Agent": BROWSER_UA, Accept: "text/html" },
  });
  if (!res) return { state: "unknown", why: "no response" };
  return classifyCraigslistPage(res.status, res.body);
}

async function ebayVerdict(find: LinkedFind): Promise<Verdict> {
  const path = ebayItemPath(find.externalId, find.url);
  if (!path) return { state: "unknown", why: "no eBay item id" };
  const token = await getEbayToken();
  if (!token) return { state: "unknown", why: "eBay keys not set" };
  const res = await request(`${EBAY_API}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
      Accept: "application/json",
    },
  });
  if (!res) return { state: "unknown", why: "no response" };
  return classifyEbayItem(res.status, json(res.body));
}

async function etsyVerdict(find: LinkedFind): Promise<Verdict> {
  const id = etsyListingId(find.externalId, find.url);
  if (!id) return { state: "unknown", why: "no Etsy listing id" };
  const key = process.env.ETSY_API_KEY;
  if (!key) return { state: "unknown", why: "Etsy key not set" };
  const res = await request(`${ETSY_API}/${id}`, {
    headers: { "x-api-key": key, Accept: "application/json" },
  });
  if (!res) return { state: "unknown", why: "no response" };
  return classifyEtsyListing(res.status, json(res.body));
}

/**
 * Fetch, and on a refusal (or no answer) fetch again as Chrome. A verdict
 * still comes only from what the shop said; the Chrome answer is read by the
 * same rules, so a challenge page stays "unknown", never "gone".
 */
async function fetchOrBrowser(
  url: string,
  headers: Record<string, string>,
  classify: (status: number, body: string, finalUrl: string) => Verdict,
): Promise<Verdict & { viaBrowser?: boolean }> {
  const res = await request(url, { headers, timeoutMs: 15000 });
  const first = res ? classify(res.status, res.body, res.finalUrl) : null;
  const refused = !res || REFUSED.has(res.status) || (first?.state === "unknown" && first.blocked);
  if (!refused && first) return first;
  const b = await browserGet(url, headers.Accept);
  if (!b) return first ?? { state: "unknown", why: "no response", blocked: true };
  const second = classify(b.status, b.body, b.finalUrl);
  // Sent to another site (a consent or bot wall) proves nothing about the listing.
  const host = (u: string) => URL.canParse(u) ? new URL(u).hostname.replace(/^www\./, "") : u;
  if (second.state === "gone" && host(b.finalUrl) !== host(url)) {
    return { state: "unknown", why: `redirected to ${host(b.finalUrl)}`, blocked: true };
  }
  return { ...second, viaBrowser: !(second.state === "unknown" && second.blocked) };
}

const liveLots = new Map<string, { at: number; handles: Set<string> | null }>();

/** The shop's live-auctions handles, read at most once every ten minutes per shop. */
async function liveLotsOf(origin: string): Promise<Set<string> | null> {
  const hit = liveLots.get(origin);
  if (hit && Date.now() - hit.at < 600_000) return hit.handles;
  let handles: Set<string> | null = null;
  await fetchOrBrowser(
    `${origin}/collections/live-auctions/products.json?limit=250`,
    { "User-Agent": SHOP_UA, Accept: "application/json" },
    (status, body) => {
      handles = liveLotHandles(status, json(body));
      return handles ? { state: "live" } : { state: "unknown", why: `HTTP ${status}`, blocked: isBlocked(status, body) };
    },
  );
  liveLots.set(origin, { at: Date.now(), handles });
  return handles;
}

async function shopVerdict(find: LinkedFind): Promise<Verdict & { viaBrowser?: boolean }> {
  const v = await shopVerdictOfPage(find);
  if (v.state !== "live") return v;
  // An auction lot stays "available" after bidding closes: ask the live-auctions list.
  const u = URL.canParse(find.url) ? new URL(find.url) : null;
  const handle = u?.pathname.match(/\/products\/([^/]+?)(?:\.js)?\/?$/)?.[1];
  if (!u || !handle || !isAuctionLot({ handle })) return v;
  return { ...judgeAuctionLot(handle, await liveLotsOf(u.origin)), viaBrowser: v.viaBrowser };
}

async function shopVerdictOfPage(find: LinkedFind): Promise<Verdict & { viaBrowser?: boolean }> {
  // Finds imported before the importer repaired doubled URLs still carry them.
  const url = unwrapDoubledUrl(find.url);
  const rules = shopRulesFor(find.sourceSite, url);
  const js = rules.shopify ? shopifyProductJs(url) : null;
  if (js) {
    return fetchOrBrowser(js, { "User-Agent": BROWSER_UA, Accept: "application/json" }, (status, body) =>
      classifyShopifyProduct(status, json(body)),
    );
  }
  let shopify = false;
  const page = await fetchOrBrowser(
    url,
    { "User-Agent": SHOP_UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
    (status, body, finalUrl) => {
      shopify = isShopifyPage(body);
      return classifyShopPage(status, url, finalUrl, body, rules);
    },
  );
  // A Shopify page that loaded but doesn't say: ask its product JSON.
  if (page.state !== "unknown" || page.blocked || !shopify) return page;
  const secondJs = shopifyProductJs(url);
  if (!secondJs) return page;
  await sleep(SHOP_GAP_MS);
  // Shops that refused Node's fetch for the page refuse it for the JSON too.
  const js2 = await fetchOrBrowser(secondJs, { "User-Agent": SHOP_UA, Accept: "application/json" }, (status, body) =>
    classifyShopifyProduct(status, json(body)),
  );
  const second = shopifySecondOpinion(js2);
  if (second) return { ...second, viaBrowser: page.viaBrowser || js2.viaBrowser };
  // Said in the pass report, so an unclear Shopify shop shows why the JSON didn't settle it.
  const jsWhy = js2.state === "unknown" ? js2.why : js2.state === "gone" && js2.reason === "NOT_FOUND" ? "HTTP 404" : js2.state;
  return { ...page, why: `${page.why}; Shopify JSON ${jsWhy}` };
}

/** What the source says about one listing, with no database writes. */
export async function sourceVerdict(
  find: Pick<Find, "sourceSite" | "url" | "externalId" | "title" | "price" | "location" | "images" | "sourceImages">,
): Promise<Verdict & { viaBrowser?: boolean }> {
  if (find.url === null) return { state: "unknown", why: "no outside link (member listing)" };
  const f = find as LinkedFind;
  return f.sourceSite === "CRAIGSLIST"
    ? craigslistVerdict(f)
    : f.sourceSite === "EBAY"
      ? ebayVerdict(f)
      : f.sourceSite === "ETSY"
        ? etsyVerdict(f)
        : shopVerdict(f);
}

/** Search the posting's region for the same item, relisted. */
async function findRelisting(find: LinkedFind): Promise<SearchResult | null> {
  const posting = parseCraigslistUrl(find.url);
  const query = relistQuery(find.title);
  if (!posting || !query) return null;

  const url = new URL(`https://${posting.site}.craigslist.org/search/sss`);
  url.searchParams.set("format", "rss");
  url.searchParams.set("query", query);
  const res = await request(url.toString(), {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/rss+xml, application/xml, text/xml, text/html",
    },
  });
  if (res && isBlocked(res.status, res.body)) {
    await noteSourceHealth("CRAIGSLIST", true, `HTTP ${res.status} on ${posting.site} relisting search`);
    return null;
  }
  if (!res || res.status !== 200) return null;

  const { match } = pickRelisting(
    {
      title: find.title,
      price: find.price,
      location: find.location,
      images: [...find.sourceImages, ...find.images],
      postingId: posting.postingId,
    },
    parseSearchResults(res.body),
  );
  return match;
}

/** Ask the source about one find and record the answer. Never throws. */
/**
 * A pending find's hotlinked source photos are what the reviewer sees. When the shop has taken one
 * down (404/410, never a timeout or block), drop it so the card doesn't show a broken image. Stored
 * photos (`images`) are never touched, and approved finds aren't either.
 */
async function dropDeadSourcePhotos(find: LinkedFind): Promise<void> {
  if (find.status !== "PENDING" || find.sourceImages.length === 0) return;
  const dead = new Set<string>();
  for (const url of find.sourceImages.slice(0, 5)) if (await photoIsDead(url)) dead.add(url);
  if (dead.size === 0) return;
  await prisma.find.updateMany({
    where: { id: find.id, status: "PENDING" },
    data: { sourceImages: find.sourceImages.filter((u) => !dead.has(u)) },
  });
}

export async function checkFind(find: LinkedFind): Promise<CheckResult> {
  const now = new Date();
  try {
    if (find.availability !== "AVAILABLE" || !isCheckable(find)) {
      return { outcome: "skipped" };
    }

    const verdict = await sourceVerdict(find);

    // Blocked, or a real answer either way: keep the Sources badge current.
    if (verdict.state !== "unknown" || verdict.blocked) {
      await noteSourceHealth(
        find.sourceSite,
        verdict.state === "unknown",
        verdict.state === "unknown" ? `${verdict.why} on a listing check` : null,
      );
    }

    if (verdict.state !== "gone") {
      if (verdict.state === "live") await dropDeadSourcePhotos(find);
      await prisma.find.update({ where: { id: find.id }, data: { sourceCheckedAt: now } });
      return verdict.state === "live"
        ? { outcome: "live", viaBrowser: verdict.viaBrowser }
        : { outcome: "unknown", blocked: verdict.blocked, note: verdict.why, viaBrowser: verdict.viaBrowser };
    }

    if (find.sourceSite === "CRAIGSLIST") {
      const relist = await findRelisting(find);
      if (relist) {
        const dupe = await prisma.find.findFirst({
          where: { id: { not: find.id }, OR: [{ url: relist.url }, { externalId: relist.url }] },
          select: { id: true },
        });
        await prisma.$transaction([
          prisma.findRevision.create({
            data: { findId: find.id, snapshot: snapshotOf(find), editorName: BOT_NAME },
          }),
          prisma.find.update({
            where: { id: find.id },
            data: {
              url: relist.url,
              // Auto-imported Craigslist finds use the posting URL as their id.
              externalId: find.externalId === find.url ? relist.url : find.externalId,
              previousUrls: { push: find.url },
              relistedAt: now,
              sourceCheckedAt: now,
            },
          }),
        ]);
        return {
          outcome: "relisted",
          note: dupe
            ? `relisted; the new posting is also find ${dupe.id}, which can be rejected`
            : "relisted",
        };
      }
    }

    await prisma.$transaction([
      prisma.findRevision.create({
        data: { findId: find.id, snapshot: snapshotOf(find), editorName: BOT_NAME },
      }),
      // Only if nobody changed it meanwhile; staff decisions win.
      prisma.find.updateMany({
        where: { id: find.id, availability: "AVAILABLE" },
        data: {
          availability: "SOLD",
          // Off the Featured row for good; the revision above keeps the old flag.
          featured: false,
          featuredAt: null,
          sourceGoneAt: now,
          sourceGoneReason: verdict.reason,
          sourceCheckedAt: now,
        },
      }),
    ]);
    return { outcome: "gone", note: verdict.reason, viaBrowser: verdict.viaBrowser };
  } catch (e) {
    console.error(`listing check failed for find ${find.id}:`, e);
    return { outcome: "unknown", note: "error" };
  }
}

// One view-triggered check per source at a time in this server process, so a
// crawler walking the site can't turn into a burst of requests to a source.
const viewChecksRunning = new Set<SourceSite>();

const VIEWED_TOUCH_MIN = 60;

/** True when the source was never asked, or not within the last maxAgeMs. */
export function isStaleCheck(checkedAt: Date | null, maxAgeMs: number): boolean {
  return !checkedAt || Date.now() - checkedAt.getTime() > maxAgeMs;
}

/** Note that a person looked at or clicked a find, so the sweep checks it first. At most once an hour per find. */
export async function touchViewed(id: string): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - VIEWED_TOUCH_MIN * 60_000);
    await prisma.find.updateMany({
      where: { id, OR: [{ lastViewedAt: null }, { lastViewedAt: { lt: cutoff } }] },
      data: { lastViewedAt: new Date() },
    });
  } catch (e) {
    console.error(`touchViewed failed for find ${id}:`, e);
  }
}

/**
 * Check one find now if it's live, checkable and not checked in the last
 * windowMin minutes. Returns the find's availability afterwards, or null when
 * nothing was checked (too recent, another check holds the source, not checkable).
 */
async function checkIfStale(id: string, windowMin: number): Promise<"AVAILABLE" | "SOLD" | null> {
  const cutoff = new Date(Date.now() - windowMin * 60_000);
  const find: Find | null = await prisma.find.findUnique({ where: { id } });
  if (!find || find.availability !== "AVAILABLE" || !isCheckable(find)) return null;
  if (find.sourceCheckedAt && find.sourceCheckedAt > cutoff) return null;
  if (viewChecksRunning.has(find.sourceSite)) return null;

  // Claim the check so simultaneous views don't all hit the source.
  const claimed = await prisma.find.updateMany({
    where: { id, OR: [{ sourceCheckedAt: null }, { sourceCheckedAt: { lt: cutoff } }] },
    data: { sourceCheckedAt: new Date() },
  });
  if (claimed.count === 0) return null;

  viewChecksRunning.add(find.sourceSite);
  try {
    const r = await checkFind(find);
    return r.outcome === "gone" ? "SOLD" : "AVAILABLE";
  } finally {
    viewChecksRunning.delete(find.sourceSite);
  }
}

/**
 * Called after a find page has been sent (Next's after()). The next view
 * shows the result.
 */
export async function checkFindOnView(id: string): Promise<void> {
  try {
    await touchViewed(id);
    await checkIfStale(id, VIEW_WINDOW_MIN);
  } catch (e) {
    console.error(`view check failed for find ${id}:`, e);
  }
}

/**
 * Like checkFindOnView, but the caller waits for the answer (up to maxWaitMs)
 * so this very visitor sees it. A slow, blocked or failed source gives
 * "unknown": the caller goes on as if nothing were wrong. The check itself
 * keeps running after the wait, so its answer still lands for the next visitor.
 */
export async function checkFindNow(
  id: string,
  opts: { windowMin?: number; maxWaitMs?: number } = {},
): Promise<{ state: "gone" | "live" | "unknown"; pending: Promise<unknown> }> {
  const windowMin = opts.windowMin ?? VIEW_WINDOW_MIN;
  const maxWaitMs = opts.maxWaitMs ?? 25_000;
  const work = (async () => {
    await touchViewed(id);
    return checkIfStale(id, windowMin);
  })().catch((e) => {
    console.error(`check failed for find ${id}:`, e);
    return null;
  });
  const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), maxWaitMs));
  const got = await Promise.race([work, timeout]);
  const state = got === "SOLD" ? "gone" : got === "AVAILABLE" ? "live" : "unknown";
  return { state, pending: work };
}

/**
 * Check live, checkable finds not checked in the last SWEEP_RECHECK_HOURS,
 * oldest check first (never checked before those), up to SWEEP_MAX checks.
 */
export async function sweepListings(): Promise<SweepResult> {
  const cutoff = new Date(Date.now() - SWEEP_RECHECK_HOURS * 3_600_000);
  const where = {
    availability: "AVAILABLE" as const,
    status: { in: ["APPROVED", "PENDING"] as ("APPROVED" | "PENDING")[] },
    sourceSite: { notIn: UNCHECKED_SOURCES },
    OR: [{ sourceCheckedAt: null }, { sourceCheckedAt: { lt: cutoff } }],
  };
  const select = { id: true, title: true, url: true, sourceSite: true, externalId: true } as const;
  const orderBy = [{ sourceCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }] as const;
  // Finds people looked at or clicked lately come first, so the daily cap is spent where a stale answer does harm.
  const viewedSince = new Date(Date.now() - SWEEP_VIEWED_DAYS * 86_400_000);
  const viewed = await prisma.find.findMany({ where: { ...where, lastViewedAt: { gte: viewedSince } }, orderBy: [...orderBy], select });
  const rest = await prisma.find.findMany({
    where: { AND: [where, { OR: [{ lastViewedAt: null }, { lastViewedAt: { lt: viewedSince } }] }] },
    orderBy: [...orderBy],
    select,
  });
  const finds = [...viewed, ...rest];

  return runSweep(
    finds.filter(isCheckable), // seed/placeholder links: leave alone
    {
      max: SWEEP_MAX,
      noKeys: [
        ...(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET ? [] : (["EBAY"] as const)),
        ...(process.env.ETSY_API_KEY ? [] : (["ETSY"] as const)),
      ],
      gapMs: (source) => SWEEP_GAP_MS[source] ?? SHOP_GAP_MS,
      check: async ({ id }) => {
        // Read late: the list can be an hour old by the time a find's turn comes.
        const find = await prisma.find.findUnique({ where: { id } });
        return find && find.url !== null && find.status !== "REJECTED" ? checkFind({ ...find, url: find.url }) : null;
      },
      reportNotes: ["error", SHOPIFY_UNAVAILABLE],
    },
  );
}
