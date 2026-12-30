/**
 * Who gets the new-finds email and what goes in it. Deterministic: plain
 * queries over favorites, mutes and what each person was already sent; no
 * model calls. Used by scripts/send-digests.ts; not imported by pages, so it
 * reads the database directly rather than through the request caches.
 */
import { publicKinds } from "@/lib/member-listings";
import type { AlertFrequency, PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { categoryPath, pathLabel, type CategoryRow } from "../categories";
import { displayPrice, viewerFor, FALLBACK_RATES, type Rates } from "../money";
import { isPhotoUrl } from "../photos";
import { countryName } from "../country";
import { SOURCE_LABELS } from "../categories";
import { subjectFor, type Digest, type DigestItem, type DigestSection } from "./render";

/** Most finds one section shows; the rest become "See N more". */
export const SECTION_MAX = 12;
/** How far back a find can be and still count as new, by frequency. */
const LOOKBACK_DAYS: Record<Exclude<AlertFrequency, "OFF">, number> = { DAILY: 3, WEEKLY: 10 };
/** A saved find ending within this long gets a heads-up, on any day, weekly readers too. */
export const ENDING_HOURS = 48;
/** A saved find that sold this long ago is old news, not worth an email. */
const SOLD_LOOKBACK_DAYS = 14;

type Node = Pick<CategoryRow, "key" | "slug" | "label" | "parentKey">;

/** A favorite and everything under it, less anything muted (and what's under that). */
export function digestScope(all: Node[], favorites: readonly string[], muted: readonly string[]): string[] {
  const kids = new Map<string | null, string[]>();
  for (const c of all) kids.set(c.parentKey, [...(kids.get(c.parentKey) ?? []), c.key]);
  const below = (k: string) => {
    const out = [k];
    for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i]) ?? []));
    return out;
  };
  const exists = new Set(all.map((c) => c.key));
  const off = new Set(muted.filter((k) => exists.has(k)).flatMap(below));
  return [...new Set(favorites.filter((k) => exists.has(k)).flatMap(below))].filter((k) => !off.has(k));
}

/** Is a digest due for this frequency, given when the last one went? Weekly goes on Sundays. */
export function isDue(freq: AlertFrequency, last: Date | null, now: Date, tz = "America/Los_Angeles"): boolean {
  if (freq === "OFF") return false;
  const hours = last ? (now.getTime() - last.getTime()) / 3_600_000 : Infinity;
  if (freq === "DAILY") return hours >= 20;
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: tz }).format(now);
  return day === "Sun" && hours >= 6 * 24;
}

/** The token an unsubscribe link carries; made once per person, kept until they ask for a new one. */
export function newToken(): string {
  return randomBytes(18).toString("base64url");
}

export type Recipient = {
  userId: string;
  /** False: the regular email isn't due today, so only an ending-soon heads-up can go. */
  due: boolean;
  email: string;
  frequency: AlertFrequency;
  token: string;
  currency: string | null;
  favorites: string[];
  muted: string[];
};

export async function recipients(db: PrismaClient, now = new Date()): Promise<Recipient[]> {
  const rows = await db.userPreference.findMany({
    where: { alertFrequency: { not: "OFF" }, user: { status: "ACTIVE" } },
    select: {
      userId: true,
      alertFrequency: true,
      alertToken: true,
      alertLastSentAt: true,
      currency: true,
      user: { select: { email: true, favoriteCategories: { select: { categoryKey: true } }, mutedCategories: { select: { categoryKey: true } } } },
    },
  });
  const out: Recipient[] = [];
  for (const r of rows) {
    let token = r.alertToken;
    if (!token) {
      token = newToken();
      await db.userPreference.update({ where: { userId: r.userId }, data: { alertToken: token } });
    }
    out.push({
      userId: r.userId,
      due: isDue(r.alertFrequency, r.alertLastSentAt, now),
      email: r.user.email,
      frequency: r.alertFrequency,
      token,
      currency: r.currency,
      favorites: r.user.favoriteCategories.map((f) => f.categoryKey),
      muted: r.user.mutedCategories.map((m) => m.categoryKey),
    });
  }
  return out;
}

const itemSelect = {
  id: true, title: true, images: true, sourceImages: true, price: true, priceAmount: true, priceCurrency: true,
  sourceSite: true, sourceName: true, location: true, country: true,
} as const;

type ItemRow = {
  id: string; title: string; images: string[]; sourceImages: string[]; price: number | null; priceAmount: number | null;
  priceCurrency: string | null; sourceSite: string; sourceName: string | null; location: string | null; country: string | null;
};

function toItem(f: ItemRow, base: string, viewer: ReturnType<typeof viewerFor>, rates: Rates): DigestItem {
  const p = displayPrice(f, viewer, rates);
  const source = f.sourceSite === "OTHER" ? f.sourceName : (SOURCE_LABELS[f.sourceSite as keyof typeof SOURCE_LABELS] ?? f.sourceName);
  const where = f.location ?? (f.country ? countryName(f.country) : null);
  return {
    id: f.id,
    title: f.title,
    url: `${base}/finds/${f.id}`,
    image: [...f.images, ...f.sourceImages].find(isPhotoUrl) ?? null,
    price: p ? p.main : null,
    place: [source, where].filter(Boolean).join(" · ") || null,
  };
}

/** "Ends in 5 hours" / "Ends tomorrow" for an ending-soon note. */
export function endsIn(at: Date, now: Date): string {
  const h = Math.max(1, Math.round((at.getTime() - now.getTime()) / 3_600_000));
  return h < 24 ? `Ends in ${h} ${h === 1 ? "hour" : "hours"}` : h < 36 ? "Ends tomorrow" : `Ends in ${Math.round(h / 24)} days`;
}

/**
 * Saved finds worth a word: ending within ENDING_HOURS (ENDING), and, in the
 * regular email only, ones that sold or left their shop since being saved (SOLD).
 * Each is told once.
 */
async function savedSection(
  db: PrismaClient, who: Recipient, base: string, viewer: ReturnType<typeof viewerFor>, rates: Rates, now: Date,
): Promise<DigestSection | null> {
  const soon = new Date(now.getTime() + ENDING_HOURS * 3_600_000);
  const ending = await db.find.findMany({
    where: {
      status: "APPROVED",
      availability: "AVAILABLE",
      sourceGoneAt: null,
      expiresAt: { gt: now, lte: soon },
      savedBy: { some: { userId: who.userId } },
      alertsSent: { none: { userId: who.userId, kind: "ENDING" } },
    },
    orderBy: { expiresAt: "asc" },
    take: SECTION_MAX,
    select: { ...itemSelect, expiresAt: true },
  });
  const items: DigestItem[] = ending.map((f) => ({ ...toItem(f, base, viewer, rates), note: endsIn(f.expiresAt!, now), kind: "ENDING" }));
  if (who.due && items.length < SECTION_MAX) {
    const since = new Date(now.getTime() - SOLD_LOOKBACK_DAYS * 86_400_000);
    const saves = await db.savedFind.findMany({
      where: {
        userId: who.userId,
        find: {
          status: "APPROVED",
          OR: [{ availability: { in: ["SOLD", "EXPIRED"] }, updatedAt: { gte: since } }, { sourceGoneAt: { gte: since } }],
          alertsSent: { none: { userId: who.userId, kind: "SOLD" } },
        },
      },
      orderBy: { createdAt: "desc" },
      take: SECTION_MAX - items.length,
      select: { createdAt: true, find: { select: { ...itemSelect, sourceGoneAt: true, updatedAt: true } } },
    });
    for (const s of saves) {
      // Gone before it was saved is no news to the person who saved it.
      if ((s.find.sourceGoneAt ?? s.find.updatedAt) < s.createdAt) continue;
      items.push({ ...toItem(s.find, base, viewer, rates), note: "Sold or no longer listed", kind: "SOLD" });
    }
  }
  if (!items.length) return null;
  return { kind: "SAVED", title: "Your saved finds", items, more: null };
}

/** "Ending soon: Rolex Submariner 5513" or "2 of your saved finds: news". */
export function savedSubject(siteName: string, s: DigestSection): string {
  const ending = s.items.filter((i) => i.note?.startsWith("Ends"));
  if (s.items.length === 1) return `${ending.length ? "Ending soon" : "Sold"}: ${s.items[0].title.slice(0, 60)} · ${siteName}`;
  return `${ending.length ? `${ending.length} saved ${ending.length === 1 ? "find ends" : "finds end"} soon` : `${s.items.length} of your saved finds sold`} · ${siteName}`;
}

/** Followed searches that make a section each, at most; the rest wait for a quieter day. */
const SEARCH_SECTIONS = 4;
const SEARCH_ITEMS = 6;

/** New matches for each followed search, one section per search with news. */
async function searchSections(
  db: PrismaClient, who: Recipient, all: Node[], base: string, viewer: ReturnType<typeof viewerFor>, rates: Rates, since: Date, already: Set<string>,
): Promise<DigestSection[]> {
  const followed = await db.followedSearch.findMany({ where: { userId: who.userId }, orderBy: { createdAt: "asc" } });
  if (!followed.length) return [];
  // Loaded here, not at the top: queries.ts opens the app's database client, which the pure tests don't want.
  const { searchFinds } = await import("../queries");
  const { categoryScope, parseSearch, toUsd } = await import("../search");
  const out: DigestSection[] = [];
  for (const s of followed) {
    if (out.length >= SEARCH_SECTIONS) break;
    const params = new URLSearchParams(s.query);
    const p = Object.fromEntries([...new Set(params.keys())].map((k) => [k, params.getAll(k).length > 1 ? params.getAll(k) : params.get(k)!]));
    const f = parseSearch({ ...p, sort: "newest" }, s.country);
    // A place that couldn't be found when followed would otherwise widen to everywhere.
    if (f.near && s.lat == null) continue;
    const r = await searchFinds(
      { ...f, sort: "newest" },
      categoryScope(all, f.cats),
      s.lat != null && s.lng != null && s.km != null ? { lat: s.lat, lng: s.lng, km: s.km } : null,
      toUsd(f.min, rates[s.currency]),
      toUsd(f.max, rates[s.currency]),
      false,
      SEARCH_ITEMS + already.size,
      [
        { availability: "AVAILABLE", createdAt: { gte: since } },
        { alertsSent: { none: { userId: who.userId, kind: "SEARCH" } } },
        { NOT: { submittedBy: who.userId } },
      ],
    );
    const fresh = r.finds.filter((x) => !already.has(x.id)).slice(0, SEARCH_ITEMS);
    if (!fresh.length) continue;
    const items = fresh.map((x) => toItem(x, base, viewer, rates));
    for (const i of items) already.add(i.id);
    const more = r.total - items.length;
    out.push({ kind: "SEARCH", title: `New for ${s.label}`, items, more: more > 0 ? { count: more, url: `${base}/search?${s.query}&sort=newest` } : null });
  }
  return out;
}

export type Built = { digest: Digest; sent: { findId: string; kind: string }[] } | null;

/** One person's email, or null when there's nothing new for them. */
export async function buildDigest(db: PrismaClient, who: Recipient, siteUrl: string, siteName: string, now = new Date()): Promise<Built> {
  // Not due: only an ending-soon heads-up can go today.
  const all = await db.category.findMany({ select: { key: true, slug: true, label: true, parentKey: true } });
  const rates: Rates = Object.fromEntries((await db.fxRate.findMany()).map((r) => [r.currency, r.usdPer]));
  const viewer = viewerFor(who.currency ?? undefined, null, Object.keys(rates).length ? rates : FALLBACK_RATES);
  const base = siteUrl.replace(/\/$/, "");
  const sections: DigestSection[] = [];
  const sent: { findId: string; kind: string }[] = [];

  const saved = await savedSection(db, who, base, viewer, rates, now);
  if (saved) {
    sections.push(saved);
    sent.push(...saved.items.map((i) => ({ findId: i.id, kind: i.kind ?? "SOLD" })));
  }

  const scope = who.due ? digestScope(all, who.favorites, who.muted) : [];
  if (scope.length && who.frequency !== "OFF") {
    const since = new Date(now.getTime() - LOOKBACK_DAYS[who.frequency] * 86_400_000);
    const where = {
      status: "APPROVED" as const,
      hasPhoto: true,
      ...publicKinds(),
      availability: "AVAILABLE" as const,
      createdAt: { gte: since },
      OR: [{ category: { in: scope } }, { alsoIn: { some: { categoryKey: { in: scope } } } }],
      alertsSent: { none: { userId: who.userId, kind: "NEW" } },
      NOT: { submittedBy: who.userId },
    };
    const [finds, total] = await Promise.all([
      db.find.findMany({
        where,
        orderBy: [{ featured: "desc" }, { score: "desc" }, { createdAt: "desc" }],
        take: SECTION_MAX,
        select: itemSelect,
      }),
      db.find.count({ where }),
    ]);
    if (finds.length) {
      const items: DigestItem[] = finds.map((f) => toItem(f, base, viewer, rates));
      // "See more" goes to the busiest favorite's page, the likeliest place for the rest.
      const busiest = who.favorites.find((k) => all.some((c) => c.key === k)) ?? null;
      sections.push({
        kind: "NEW",
        title: "New in your categories",
        items,
        more: total > items.length && busiest ? { count: total - items.length, url: `${base}/categories/${categoryPath(all, busiest)}` } : null,
      });
      sent.push(...items.map((i) => ({ findId: i.id, kind: "NEW" })));
    }
  }

  if (who.due && who.frequency !== "OFF") {
    const since = new Date(now.getTime() - LOOKBACK_DAYS[who.frequency] * 86_400_000);
    const already = new Set(sent.map((x) => x.findId));
    for (const sec of await searchSections(db, who, all, base, viewer, rates, since, already)) {
      sections.push(sec);
      sent.push(...sec.items.map((i) => ({ findId: i.id, kind: "SEARCH" })));
    }
  }

  if (!sections.length) return null;
  const newCount = sections.find((s) => s.kind === "NEW");
  const searches = sections.filter((s) => s.kind === "SEARCH");
  const labels = who.favorites.filter((k) => all.some((c) => c.key === k)).map((k) => pathLabel(all as CategoryRow[], k).split(" › ").pop()!);
  return {
    digest: {
      siteName,
      siteUrl: base,
      subject: newCount || searches.length
        ? subjectFor(siteName, [...(newCount ? [newCount] : []), ...searches], [...(newCount ? labels : []), ...searches.map((x) => x.title.replace(/^New for /, ""))])
        : savedSubject(siteName, saved!),
      intro: !newCount && !searches.length
        ? "News on finds you saved."
        : `${who.frequency === "WEEKLY" ? "This week's" : "Today's"} new finds ${newCount && searches.length ? "in the categories you starred and the searches you follow" : newCount ? "in the categories you starred" : "for the searches you follow"}.`,
      sections,
      settingsUrl: `${base}/account#email`,
      unsubscribeUrl: `${base}/alerts/off?t=${encodeURIComponent(who.token)}`,
    },
    sent,
  };
}
