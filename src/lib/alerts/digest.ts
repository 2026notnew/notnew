/**
 * Who gets the new-finds email and what goes in it. Deterministic: plain
 * queries over favorites, mutes and what each person was already sent; no
 * model calls. Used by scripts/send-digests.ts; not imported by pages, so it
 * reads the database directly rather than through the request caches.
 */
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
    if (!isDue(r.alertFrequency, r.alertLastSentAt, now)) continue;
    let token = r.alertToken;
    if (!token) {
      token = newToken();
      await db.userPreference.update({ where: { userId: r.userId }, data: { alertToken: token } });
    }
    out.push({
      userId: r.userId,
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

export type Built = { digest: Digest; sent: { findId: string; kind: string }[] } | null;

/** One person's email, or null when there's nothing new for them. */
export async function buildDigest(db: PrismaClient, who: Recipient, siteUrl: string, siteName: string, now = new Date()): Promise<Built> {
  const all = await db.category.findMany({ select: { key: true, slug: true, label: true, parentKey: true } });
  const rates: Rates = Object.fromEntries((await db.fxRate.findMany()).map((r) => [r.currency, r.usdPer]));
  const viewer = viewerFor(who.currency ?? undefined, null, Object.keys(rates).length ? rates : FALLBACK_RATES);
  const base = siteUrl.replace(/\/$/, "");
  const sections: DigestSection[] = [];
  const sent: { findId: string; kind: string }[] = [];

  const scope = digestScope(all, who.favorites, who.muted);
  if (scope.length && who.frequency !== "OFF") {
    const since = new Date(now.getTime() - LOOKBACK_DAYS[who.frequency] * 86_400_000);
    const where = {
      status: "APPROVED" as const,
      hasPhoto: true,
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
        select: {
          id: true, title: true, images: true, sourceImages: true, price: true, priceAmount: true, priceCurrency: true,
          sourceSite: true, sourceName: true, location: true, country: true, category: true,
        },
      }),
      db.find.count({ where }),
    ]);
    if (finds.length) {
      const items: DigestItem[] = finds.map((f) => {
        const p = displayPrice(f, viewer, rates);
        const source = f.sourceSite === "OTHER" ? f.sourceName : (SOURCE_LABELS[f.sourceSite] ?? f.sourceName);
        const where = f.location ?? (f.country ? countryName(f.country) : null);
        return {
          id: f.id,
          title: f.title,
          url: `${base}/finds/${f.id}`,
          image: [...f.images, ...f.sourceImages].find(isPhotoUrl) ?? null,
          price: p ? p.main : null,
          place: [source, where].filter(Boolean).join(" · ") || null,
        };
      });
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

  if (!sections.length) return null;
  const labels = who.favorites.filter((k) => all.some((c) => c.key === k)).map((k) => pathLabel(all as CategoryRow[], k).split(" › ").pop()!);
  return {
    digest: {
      siteName,
      siteUrl: base,
      subject: subjectFor(siteName, sections, labels),
      intro: who.frequency === "WEEKLY" ? "This week's new finds in the categories you starred." : "Today's new finds in the categories you starred.",
      sections,
      settingsUrl: `${base}/account#email`,
      unsubscribeUrl: `${base}/alerts/off?t=${encodeURIComponent(who.token)}`,
    },
    sent,
  };
}
