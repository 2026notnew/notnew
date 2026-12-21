/**
 * The daily finds run (scripts/ingest.ts at 6:15 AM, or "Find candidates
 * now" on Admin > Sources):
 *   1. tidy up: unreviewed picks older than a week expire, and pool rows no
 *      search has returned for a few days are dropped;
 *   2. ask every active saved search for its newest listings, in the US and
 *      in one rotating country abroad, and keep only what passes the filters
 *      in filters.ts (old or collectible, not new, $100+, with a photo);
 *   3. put the day's best in the queue: 100 by default, 75% US, spread
 *      across categories, searches and sellers, no repeats.
 * All of it is plain code: no AI, no photo copying. Photos are copied to S3
 * and descriptions written only when you approve a find.
 */
import type { ModerationVerdict } from "./moderate";
import type { SourceSite } from "@prisma/client";
import { conditionFor } from "@/lib/condition";
import { prisma } from "@/lib/prisma";
import { ebayAdapter } from "@/lib/ingest/ebay";
import { etsyAdapter } from "@/lib/ingest/etsy";
import { craigslistAdapter } from "@/lib/ingest/craigslist";
import { reverbAdapter } from "@/lib/ingest/reverb";
import { gsaAdapter } from "@/lib/ingest/gsa";
import { forumsAdapter } from "@/lib/ingest/forums";
import type { Candidate, SourceAdapter } from "@/lib/ingest/types";
import { ABROAD, ABROAD_SOURCES, QUEUE } from "./config";
import { fingerprint, screen, toUsd, type ScreenReason } from "./filters";
import { scoreCandidate, searchWeight } from "./score";
import { pickDaily, type Pickable } from "./allocate";
import { priceText } from "./format";
import { withPosterRules } from "@/lib/posters";
import { brandAdRoute } from "@/lib/brand-ads";
import { routeByTheme, themedCategories } from "@/lib/children-db";
import { SITE_NAME, SITE_DOMAIN, STAFF_DISPLAY_NAME, SYSTEM_CLERK_ID } from "@/lib/site";

const ADAPTERS: Partial<Record<SourceSite, SourceAdapter>> = {
  EBAY: ebayAdapter,
  ETSY: etsyAdapter,
  CRAIGSLIST: craigslistAdapter,
  REVERB: reverbAdapter,
  GSA_AUCTIONS: gsaAdapter,
  FORUMS: forumsAdapter,
};

/** Adapters by source, for the Sources page and scripts/check-sources.ts. */
export function adapterFor(source: SourceSite): SourceAdapter | undefined {
  return ADAPTERS[source];
}

const DAY = 86_400_000;

export function startOfDay(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

export { STAFF_DISPLAY_NAME };

let themed: { key: string; theme: string | null; parentKey: string | null }[] = [];
let categoryKeys = new Set<string>();

/** Category and cross-lists for a candidate: theme, then poster, then brand-advertising rules. */
function placed(category: string, item: { title: string; url: string }) {
  const p = withPosterRules(routeByTheme(category, { title: item.title }, themed), item);
  const b = brandAdRoute(p.category, item, categoryKeys);
  return b.rule ? { category: b.category, subcategories: p.subcategories, alsoIn: b.alsoIn } : p;
}

/** The system account that owns finds from the queue. Keyed on its fixed clerkId; the username is only what people see. */
export async function botUserId(): Promise<string> {
  const bot = await prisma.user.upsert({
    where: { clerkId: SYSTEM_CLERK_ID },
    update: {},
    create: {
      clerkId: SYSTEM_CLERK_ID,
      email: `bot@${SITE_DOMAIN}`,
      username: STAFF_DISPLAY_NAME,
      role: "ADMIN",
    },
  });
  return bot.id;
}

/** Which country abroad a search visits today. */
export function abroadFor(searchIndex: number, now: Date): { code: string; name: string } {
  const day = Math.floor(now.getTime() / DAY);
  return ABROAD[(day + searchIndex) % ABROAD.length];
}

export type SourcingResult = {
  fetched: number;
  added: number;
  filtered: Partial<Record<ScreenReason | "already on the site", number>>;
  queued: number;
  queuedAbroad: number;
  queuedToday: number;
  poolSize: number;
  expired: number;
  dropped: number;
  perSearch: {
    query: string;
    source: SourceSite;
    market: string;
    fetched: number;
    kept: number;
    failed?: boolean;
  }[];
  notes: string[];
};

export async function runSourcing(now = new Date()): Promise<SourcingResult> {
  themed = await themedCategories();
  categoryKeys = new Set((await prisma.category.findMany({ select: { key: true } })).map((c) => c.key));
  const result: SourcingResult = {
    fetched: 0,
    added: 0,
    filtered: {},
    queued: 0,
    queuedAbroad: 0,
    queuedToday: 0,
    poolSize: 0,
    expired: 0,
    dropped: 0,
    perSearch: [],
    notes: [],
  };
  const nowYear = now.getFullYear();
  const filteredOut = (reason: keyof SourcingResult["filtered"]) => {
    result.filtered[reason] = (result.filtered[reason] ?? 0) + 1;
  };

  // 1. Tidy up.
  result.expired = (
    await prisma.queueItem.updateMany({
      where: { status: "QUEUED", queuedAt: { lt: new Date(now.getTime() - QUEUE.reviewDays * DAY) } },
      data: { status: "EXPIRED" },
    })
  ).count;
  result.dropped = (
    await prisma.queueItem.deleteMany({
      where: { status: "POOL", lastSeenAt: { lt: new Date(now.getTime() - QUEUE.poolDays * DAY) } },
    })
  ).count;

  // 2. Fetch and filter.
  const searches = await prisma.savedSearch.findMany({
    where: { active: true },
    orderBy: { createdAt: "asc" },
  });
  if (!searches.length) result.notes.push("No active saved searches. Add some on Admin > Sources.");

  for (const [i, s] of searches.entries()) {
    const adapter = ADAPTERS[s.source];
    if (!adapter || !adapter.isConfigured()) {
      result.notes.push(`${s.source} "${s.query}": not set up, skipped`);
      continue;
    }

    const markets: ({ code: string; name: string } | null)[] = [null];
    if (s.international && ABROAD_SOURCES.includes(s.source)) markets.push(abroadFor(i, now));

    let keptForSearch = 0;
    for (const market of markets) {
      const row = {
        query: s.query,
        source: s.source,
        market: market?.name ?? "US",
        fetched: 0,
        kept: 0,
        failed: false,
      };
      result.perSearch.push(row);

      let candidates: Candidate[] = [];
      try {
        candidates = await adapter.search({
          query: s.query,
          minPrice: s.minPrice,
          limit: QUEUE.fetchLimit,
          region: s.region,
          category: s.category,
          abroad: market,
        });
      } catch {
        row.failed = true;
        continue;
      }
      row.fetched = candidates.length;
      result.fetched += candidates.length;

      // A search over several niche sites returns each item with its own site.
      const sourceOf = (c: Candidate): SourceSite => c.source ?? s.source;
      const keyOf = (src: SourceSite, externalId: string) => `${src}|${externalId}`;

      const passing = new Map<string, Candidate & { priceUsd: number; eraYear: number | null; hold?: ModerationVerdict }>();
      for (const c of candidates) {
        const priceUsd = c.price ?? toUsd(c.originalPrice ?? null, c.currency);
        const verdict = screen(
          {
            source: sourceOf(c),
            title: c.title,
            priceUsd,
            imageUrl: c.imageUrl,
            conditionId: c.conditionId,
            whenMade: c.whenMade,
            yearHint: c.yearHint,
            oldItemsOnly: c.oldItemsOnly,
            url: c.url,
          },
          { minPrice: s.minPrice, excludeWords: s.excludeWords ?? [], nowYear },
        );
        if (!verdict.ok) {
          filteredOut(verdict.reason);
          continue;
        }
        passing.set(keyOf(sourceOf(c), c.externalId), {
          ...c,
          priceUsd: priceUsd!,
          eraYear: verdict.eraYear,
          hold: verdict.hold,
        });
      }
      if (!passing.size) continue;

      // Skip anything already on the site, and anything already in the queue
      // (a skipped item never comes back). Pool rows just get marked as seen.
      const list = [...passing.values()];
      const onSite = await prisma.find.findMany({
        where: {
          OR: [
            { externalId: { in: list.map((c) => c.externalId) } },
            { url: { in: list.map((c) => c.url) } },
          ],
        },
        select: { externalId: true, url: true },
      });
      const siteKeys = new Set(onSite.flatMap((f) => [f.externalId, f.url]).filter(Boolean));
      const known = await prisma.queueItem.findMany({
        where: { externalId: { in: list.map((c) => c.externalId) } },
        select: { id: true, source: true, externalId: true, status: true },
      });
      const knownIds = new Set(known.map((k) => keyOf(k.source, k.externalId)));
      const seenAgain = known.filter((k) => k.status === "POOL").map((k) => k.id);
      if (seenAgain.length) {
        await prisma.queueItem.updateMany({
          where: { id: { in: seenAgain } },
          data: { lastSeenAt: now },
        });
      }

      const fresh = list.filter((c) => {
        if (siteKeys.has(c.externalId) || siteKeys.has(c.url)) {
          filteredOut("already on the site");
          return false;
        }
        return !knownIds.has(keyOf(sourceOf(c), c.externalId));
      });

      if (fresh.length) {
        const created = await prisma.queueItem.createMany({
          skipDuplicates: true,
          data: fresh.map((c) => {
            const country = (c.country ?? market?.code ?? "US").toUpperCase();
            return {
              origin: "AUTOMATED" as const,
              source: sourceOf(c),
              externalId: c.externalId,
              url: c.url,
              title: c.title.slice(0, 200),
              priceUsd: c.priceUsd,
              priceText: priceText(c.originalPrice ?? null, c.currency),
              country,
              abroad: country !== "US",
              location: c.location,
              imageUrl: c.imageUrl!,
              sourceImages: c.sourceImages.slice(0, 11),
              ...placed(s.category, { title: c.title, url: c.url }),
              eraYear: c.eraYear,
              condition: conditionFor({ source: sourceOf(c), conditionId: c.conditionId, title: c.title }),
              listedAt: c.listedAt ?? null,
              seller: c.seller ?? null,
              favorites: c.favorites ?? null,
              fingerprint: fingerprint(c.title, c.priceUsd, `${sourceOf(c)}:${c.externalId}`),
              searchId: s.id,
              ruleId: c.hold?.ruleId ?? null,
              holdReason: c.hold?.reason ?? null,
              firstSeenAt: now,
              lastSeenAt: now,
            };
          }),
        });
        row.kept = created.count;
        keptForSearch += created.count;
        result.added += created.count;
      }
    }

    await prisma.savedSearch.update({
      where: { id: s.id },
      data: { lastRunAt: now, lastCount: keptForSearch },
    });
  }

  // 3. Pick the day's list.
  const today = startOfDay(now);
  const pickedToday = await prisma.queueItem.findMany({
    where: { queuedAt: { gte: today } },
    select: { abroad: true, searchId: true, seller: true },
  });
  const usTarget = Math.round(QUEUE.dailySize * QUEUE.usShare);
  const abroadTarget = QUEUE.dailySize - usTarget;
  const needUs = Math.max(0, usTarget - pickedToday.filter((p) => !p.abroad).length);
  const needAbroad = Math.max(0, abroadTarget - pickedToday.filter((p) => p.abroad).length);

  const pool = await prisma.queueItem.findMany({
    where: { status: "POOL" },
    select: {
      id: true,
      title: true,
      category: true,
      abroad: true,
      listedAt: true,
      sourceImages: true,
      eraYear: true,
      favorites: true,
      searchId: true,
      seller: true,
      fingerprint: true,
    },
  });
  result.poolSize = pool.length;

  if (needUs + needAbroad > 0 && pool.length) {
    const history = await prisma.queueItem.groupBy({
      by: ["searchId", "status"],
      where: { status: { in: ["APPROVED", "SKIPPED"] }, searchId: { not: null } },
      _count: { _all: true },
    });
    const tally = new Map<string, { approved: number; skipped: number }>();
    for (const h of history) {
      const t = tally.get(h.searchId!) ?? { approved: 0, skipped: 0 };
      if (h.status === "APPROVED") t.approved += h._count._all;
      else t.skipped += h._count._all;
      tally.set(h.searchId!, t);
    }
    const boosts = new Map(searches.map((s) => [s.id, s.boostWords ?? []]));

    const scored = new Map<string, number>();
    const pickable: Pickable[] = pool.map((p) => {
      const score = scoreCandidate(
        {
          title: p.title,
          listedAt: p.listedAt,
          photoCount: 1 + p.sourceImages.length,
          eraYear: p.eraYear,
          favorites: p.favorites,
          boostWords: (p.searchId && boosts.get(p.searchId)) || [],
        },
        now,
      );
      scored.set(p.id, score);
      const t = (p.searchId && tally.get(p.searchId)) || { approved: 0, skipped: 0 };
      return {
        id: p.id,
        category: p.category,
        abroad: p.abroad,
        effective: score * searchWeight(t.approved, t.skipped),
        searchId: p.searchId,
        seller: p.seller,
        fingerprint: p.fingerprint,
      };
    });

    // Duplicates of anything already shown to you or on the site stay out.
    const [shown, finds] = await Promise.all([
      prisma.queueItem.findMany({
        where: { status: { not: "POOL" } },
        select: { fingerprint: true },
        distinct: ["fingerprint"],
      }),
      prisma.find.findMany({ select: { id: true, title: true, price: true } }),
    ]);
    const seenFingerprints = new Set([
      ...shown.map((s) => s.fingerprint),
      ...finds.map((f) => fingerprint(f.title, f.price, f.id)),
    ]);

    const count = (key: (p: (typeof pickedToday)[number]) => string | null) => {
      const m = new Map<string, number>();
      for (const p of pickedToday) {
        const k = key(p);
        if (k) m.set(k, (m.get(k) ?? 0) + 1);
      }
      return m;
    };

    // With only a few searches, let each take more so the day still fills.
    const perSearchCap = Math.max(
      QUEUE.perSearchCap,
      Math.ceil((2 * QUEUE.dailySize) / Math.max(1, searches.length)),
    );

    const picks = pickDaily(pickable, {
      us: needUs,
      abroad: needAbroad,
      perSearchCap,
      perSellerCap: QUEUE.perSellerCap,
      usedBySearch: count((p) => p.searchId),
      usedBySeller: count((p) => p.seller),
      seenFingerprints,
    });

    await prisma.$transaction(
      picks.map((p) =>
        prisma.queueItem.update({
          where: { id: p.id },
          data: { status: "QUEUED", queuedAt: now, score: scored.get(p.id) ?? 0 },
        }),
      ),
    );
    result.queued = picks.length;
    result.queuedAbroad = picks.filter((p) => p.abroad).length;
    result.poolSize -= picks.length;
  }

  result.queuedToday = pickedToday.length + result.queued;
  if (result.queuedToday < QUEUE.dailySize) {
    result.notes.push(
      `Only ${result.queuedToday} of ${QUEUE.dailySize} found today. More saved searches, or broader ones, fill the gap.`,
    );
  }
  return result;
}
