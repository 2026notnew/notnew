import type { Find, SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { snapshotOf } from "@/lib/find-snapshot";
import { getToken as getEbayToken } from "./ebay";
import { noteSourceHealth } from "./health";
import {
  classifyCraigslistPage,
  isBlocked,
  classifyEbayItem,
  classifyEtsyListing,
  ebayItemPath,
  etsyListingId,
  parseCraigslistUrl,
  parseSearchResults,
  pickRelisting,
  relistQuery,
  type SearchResult,
  type Verdict,
} from "./listing-status";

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
 *
 * A block (403, 429, a block page, even one sent with a 404) is never "gone":
 * the find stays as it is and the block shows on Admin > Sources.
 *
 * Runs two ways: when someone views a find (at most once per
 * LISTING_VIEW_CHECK_MINUTES per find), and in the daily sweep from
 * scripts/ingest.ts for finds nobody looked at.
 */

const VIEW_WINDOW_MIN = Number(process.env.LISTING_VIEW_CHECK_MINUTES ?? 15);
const SWEEP_RECHECK_HOURS = Number(process.env.LISTING_RECHECK_HOURS ?? 20);
const SWEEP_MAX = Number(process.env.LISTING_SWEEP_MAX ?? 500);

const BROWSER_UA = "Mozilla/5.0 (compatible; NotNewBot/1.0; +https://notnew.com)";
const EBAY_API = "https://api.ebay.com";
const ETSY_API = "https://openapi.etsy.com/v3/application/listings";
const BOT_NAME = "notnew-bot (listing check)";

// Pause between requests to one source during the sweep. Craigslist has no
// API, so it gets the longest gap.
const SWEEP_GAP_MS: Partial<Record<SourceSite, number>> = {
  CRAIGSLIST: 2000,
  EBAY: 250,
  ETSY: 250,
};

const CHECKED_SOURCES: SourceSite[] = ["CRAIGSLIST", "EBAY", "ETSY"];

export type CheckOutcome = "live" | "gone" | "relisted" | "unknown" | "skipped";

export type CheckResult = {
  outcome: CheckOutcome;
  blocked?: boolean;
  note?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Can this find be checked at all? Seed and placeholder links can't. */
export function isCheckable(f: Pick<Find, "sourceSite" | "url" | "externalId">): boolean {
  switch (f.sourceSite) {
    case "CRAIGSLIST":
      return !!parseCraigslistUrl(f.url);
    case "EBAY":
      return !!ebayItemPath(f.externalId, f.url);
    case "ETSY":
      return !!etsyListingId(f.externalId, f.url);
    default:
      return false;
  }
}

async function request(
  url: string,
  init: { headers: Record<string, string>; timeoutMs?: number },
): Promise<{ status: number; body: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), init.timeoutMs ?? 8000);
  try {
    const res = await fetch(url, {
      headers: init.headers,
      signal: controller.signal,
      redirect: "follow",
    });
    const body = (await res.text()).slice(0, 600_000);
    return { status: res.status, body };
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

async function craigslistVerdict(find: Find): Promise<Verdict> {
  const res = await request(find.url, {
    headers: { "User-Agent": BROWSER_UA, Accept: "text/html" },
  });
  if (!res) return { state: "unknown", why: "no response" };
  return classifyCraigslistPage(res.status, res.body);
}

async function ebayVerdict(find: Find): Promise<Verdict> {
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

async function etsyVerdict(find: Find): Promise<Verdict> {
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

/** Search the posting's region for the same item, relisted. */
async function findRelisting(find: Find): Promise<SearchResult | null> {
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
export async function checkFind(find: Find): Promise<CheckResult> {
  const now = new Date();
  try {
    if (find.availability !== "AVAILABLE" || !isCheckable(find)) {
      return { outcome: "skipped" };
    }

    const verdict =
      find.sourceSite === "CRAIGSLIST"
        ? await craigslistVerdict(find)
        : find.sourceSite === "EBAY"
          ? await ebayVerdict(find)
          : await etsyVerdict(find);

    // Blocked, or a real answer either way: keep the Sources badge current.
    if (verdict.state !== "unknown" || verdict.blocked) {
      await noteSourceHealth(
        find.sourceSite,
        verdict.state === "unknown",
        verdict.state === "unknown" ? `${verdict.why} on a listing check` : null,
      );
    }

    if (verdict.state !== "gone") {
      await prisma.find.update({ where: { id: find.id }, data: { sourceCheckedAt: now } });
      return verdict.state === "live"
        ? { outcome: "live" }
        : { outcome: "unknown", blocked: verdict.blocked, note: verdict.why };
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
          sourceGoneAt: now,
          sourceGoneReason: verdict.reason,
          sourceCheckedAt: now,
        },
      }),
    ]);
    return { outcome: "gone", note: verdict.reason };
  } catch (e) {
    console.error(`listing check failed for find ${find.id}:`, e);
    return { outcome: "unknown", note: "error" };
  }
}

// One view-triggered check per source at a time in this server process, so a
// crawler walking the site can't turn into a burst of requests to a source.
const viewChecksRunning = new Set<SourceSite>();

/**
 * Called after a find page has been sent (Next's after()). Checks the find
 * if it's live, checkable, and wasn't checked in the last VIEW_WINDOW_MIN
 * minutes. The next view shows the result.
 */
export async function checkFindOnView(id: string): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - VIEW_WINDOW_MIN * 60_000);
    const find: Find | null = await prisma.find.findUnique({ where: { id } });
    if (!find || find.availability !== "AVAILABLE" || !isCheckable(find)) return;
    if (find.sourceCheckedAt && find.sourceCheckedAt > cutoff) return;
    if (viewChecksRunning.has(find.sourceSite)) return;

    // Claim the check so simultaneous views don't all hit the source.
    const claimed = await prisma.find.updateMany({
      where: {
        id,
        OR: [{ sourceCheckedAt: null }, { sourceCheckedAt: { lt: cutoff } }],
      },
      data: { sourceCheckedAt: new Date() },
    });
    if (claimed.count === 0) return;

    viewChecksRunning.add(find.sourceSite);
    try {
      await checkFind(find);
    } finally {
      viewChecksRunning.delete(find.sourceSite);
    }
  } catch (e) {
    console.error(`view check failed for find ${id}:`, e);
  }
}

export type SweepResult = {
  checked: number;
  bySource: Partial<Record<SourceSite, Record<CheckOutcome, number>>>;
  stopped: SourceSite[]; // sources we stopped asking because they blocked us
  notes: string[];
};

/**
 * Check every live, checkable find not checked in the last
 * SWEEP_RECHECK_HOURS, oldest check first. Finds never checked go first, so
 * the first run after deploying covers everything already in the database.
 */
export async function sweepListings(): Promise<SweepResult> {
  const cutoff = new Date(Date.now() - SWEEP_RECHECK_HOURS * 3_600_000);
  const finds: Find[] = await prisma.find.findMany({
    where: {
      availability: "AVAILABLE",
      status: { in: ["APPROVED", "PENDING"] },
      sourceSite: { in: CHECKED_SOURCES },
      OR: [{ sourceCheckedAt: null }, { sourceCheckedAt: { lt: cutoff } }],
    },
    orderBy: [{ sourceCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: SWEEP_MAX,
  });

  const result: SweepResult = { checked: 0, bySource: {}, stopped: [], notes: [] };
  const blockedInARow: Partial<Record<SourceSite, number>> = {};

  for (const find of finds) {
    if (!isCheckable(find)) continue; // seed/placeholder links: leave alone
    const src = find.sourceSite;
    if (result.stopped.includes(src)) continue;

    const r = await checkFind(find);
    result.checked++;
    const tally = (result.bySource[src] ??= {
      live: 0,
      gone: 0,
      relisted: 0,
      unknown: 0,
      skipped: 0,
    });
    tally[r.outcome]++;
    if (r.outcome === "gone" || r.outcome === "relisted" || r.note === "error") {
      result.notes.push(`${src} ${find.id} "${find.title.slice(0, 60)}": ${r.note ?? r.outcome}`);
    }

    // Three blocks in a row from one source: stop asking it until tomorrow.
    blockedInARow[src] = r.blocked ? (blockedInARow[src] ?? 0) + 1 : 0;
    if ((blockedInARow[src] ?? 0) >= 3) result.stopped.push(src);

    await sleep(SWEEP_GAP_MS[src] ?? 500);
  }
  return result;
}
