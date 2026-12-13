/**
 * Load the daily finds files into the approval queue (/admin/queue).
 * Nothing goes public: items land as QUEUED and wait for approve or skip.
 * Plain HTTP and string rules; no AI anywhere.
 *
 * Input: ~/notnew-server/inbox/finds-*.json, each an array of
 *   { url, title, note?, price, shop, category?, imageUrl?, theme? }
 * Rules (shop -> source, keywords -> category/theme, currency rates):
 *   config/import-finds.json
 * Each file is moved to inbox/done/ once read.
 *
 * Usage: npx tsx scripts/import-finds.ts [--dry-run] [--inbox DIR]
 */
import dotenv from "dotenv";
import { readFileSync, readdirSync, mkdirSync, renameSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";
dotenv.config({ path: ".env.local" });

type InboxItem = {
  url?: unknown;
  title?: unknown;
  note?: unknown;
  price?: unknown;
  shop?: unknown;
  category?: unknown;
  imageUrl?: unknown;
  theme?: unknown;
};
type ShopRule = { source: string; match: string[]; currency?: string; country?: string };
type Rules = {
  usdPer: Record<string, number>;
  shops: ShopRule[];
  categories: { category: string; keywords: string[] }[];
  themes: { theme: string; keywords: string[] }[];
};

const IMAGE_TIMEOUT_MS = 15_000;
const IMAGE_CONCURRENCY = 4;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const inboxArg = args.indexOf("--inbox");
const INBOX = inboxArg >= 0 ? args[inboxArg + 1] : join(homedir(), "notnew-server", "inbox");
const RULES: Rules = JSON.parse(
  readFileSync(join(__dirname, "..", "config", "import-finds.json"), "utf8"),
);

const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");

function words(s: string): string {
  return ` ${s.toLowerCase().replace(/[^a-z0-9&:+-]+/g, " ").trim()} `;
}

function hasKeyword(text: string, kw: string): boolean {
  return text.includes(` ${kw.toLowerCase().replace(/[^a-z0-9&:+-]+/g, " ").trim()} `);
}

function shopFor(shop: string, url: URL): ShopRule & { sourceName: string | null } {
  const hay = `${shop.toLowerCase()} ${url.hostname.toLowerCase()}`;
  const rule = RULES.shops.find((r) => r.match.some((m) => hay.includes(m.toLowerCase())));
  return rule
    ? { ...rule, sourceName: null }
    : { source: "OTHER", match: [], sourceName: shop || url.hostname.replace(/^www\./, "") };
}

/** Same listing, same key: host + path, no query, no trailing slash, any case. */
function externalIdFor(url: URL): string {
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
  return `${url.hostname.replace(/^www\./, "").toLowerCase()}${path.toLowerCase()}`;
}

const SYMBOL: Record<string, string> = { "£": "GBP", "€": "EUR", $: "USD" };

/** "£1,250", "1.250,00 €", "EUR 900", 450 -> amount and currency. */
export function parsePrice(
  raw: unknown,
  fallbackCurrency = "USD",
): { amount: number; currency: string; text: string } | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return { amount: raw, currency: fallbackCurrency, text: String(raw) };
  }
  const text = str(raw);
  if (!text) return null;
  const sym = text.match(/[£€$]/)?.[0];
  const code = text.toUpperCase().match(/\b(USD|GBP|EUR)\b/)?.[1];
  const currency = code ?? (sym ? SYMBOL[sym] : fallbackCurrency);
  const num = text.match(/\d[\d.,\s]*/)?.[0].replace(/\s/g, "");
  if (!num) return null;
  // The last separator followed by exactly two digits is the decimal point.
  const dec = num.match(/[.,](\d{2})$/);
  const whole = (dec ? num.slice(0, -3) : num).replace(/[.,]/g, "");
  const amount = Number(dec ? `${whole}.${dec[1]}` : whole);
  return Number.isFinite(amount) && amount > 0 ? { amount, currency, text } : null;
}

function toUsd(amount: number, currency: string): number | null {
  const rate = RULES.usdPer[currency.toUpperCase()];
  return rate ? Math.round(amount * rate * 100) / 100 : null;
}

const CATEGORY_LABELS: Record<string, string> = {};

function categoryFor(given: string, text: string, valid: Set<string>): string {
  const key = given.toUpperCase().replace(/[^A-Z]+/g, "_").replace(/^_|_$/g, "");
  if (valid.has(key)) return key;
  if (CATEGORY_LABELS[given.toLowerCase()]) return CATEGORY_LABELS[given.toLowerCase()];
  for (const r of RULES.categories) {
    if (valid.has(r.category) && r.keywords.some((k) => hasKeyword(text, k))) return r.category;
  }
  return "CURIOSITIES";
}

function themeFor(given: string, text: string): string | null {
  if (given) return given.toLowerCase();
  for (const r of RULES.themes) {
    if (r.keywords.some((k) => hasKeyword(text, k))) return r.theme;
  }
  return null;
}

async function ogImage(pageUrl: string): Promise<string | null> {
  try {
    const res = await fetch(pageUrl, {
      headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 800_000);
    const m =
      html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']+)/i) ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
    if (!m) return null;
    const src = m[1].replace(/&amp;/g, "&").trim();
    return new URL(src, res.url || pageUrl).href.replace(/^http:/, "https:");
  } catch {
    return null;
  }
}

/** Run fn over items, `limit` at a time. */
async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

type Totals = { read: number; queued: number; dupes: number; noImage: number; errors: number };

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { fingerprint } = await import("../src/lib/sourcing/filters");
  const { CATEGORIES } = await import("../src/lib/categories");
  const { Category, SourceSite } = await import("@prisma/client");
  const validCategories = new Set<string>(Object.values(Category));
  const validSources = new Set<string>(Object.values(SourceSite));
  for (const c of CATEGORIES) {
    CATEGORY_LABELS[c.label.toLowerCase()] = c.value;
    CATEGORY_LABELS[c.slug] = c.value;
  }

  if (!existsSync(INBOX)) {
    console.log(`No inbox at ${INBOX}; nothing to do.`);
    return;
  }
  const files = readdirSync(INBOX)
    .filter((f) => /^finds-.*\.json$/.test(f))
    .sort();
  if (files.length === 0) {
    console.log(`No finds-*.json in ${INBOX}.`);
    return;
  }

  const all: Totals = { read: 0, queued: 0, dupes: 0, noImage: 0, errors: 0 };
  let badFiles = 0;
  for (const file of files) {
    const path = join(INBOX, file);
    const t: Totals = { read: 0, queued: 0, dupes: 0, noImage: 0, errors: 0 };
    let items: InboxItem[];
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8"));
      if (!Array.isArray(parsed)) throw new Error("not a JSON array");
      items = parsed;
    } catch (e) {
      console.error(`${file}: can't read (${(e as Error).message}); left in the inbox.`);
      badFiles++;
      continue;
    }
    t.read = items.length;

    // Shape and rules first, then images for the ones that need fetching.
    type Prepared = {
      url: string;
      title: string;
      source: string;
      sourceName: string | null;
      externalId: string;
      country: string | null;
      price: ReturnType<typeof parsePrice>;
      category: string;
      theme: string | null;
      imageUrl: string | null;
    };
    const prepared: Prepared[] = [];
    const seenInFile = new Set<string>();
    for (const raw of items) {
      const url = str(raw?.url);
      const title = str(raw?.title).slice(0, 300);
      let u: URL;
      try {
        u = new URL(url);
        if (!/^https?:$/.test(u.protocol) || !title) throw new Error();
      } catch {
        t.errors++;
        console.error(`  ${file}: skipped, needs a http(s) url and a title: ${url || "(no url)"}`);
        continue;
      }
      const shop = shopFor(str(raw.shop), u);
      if (!validSources.has(shop.source)) {
        t.errors++;
        console.error(`  ${file}: config names unknown source ${shop.source}`);
        continue;
      }
      const externalId = externalIdFor(u);
      const key = `${shop.source}|${externalId}`;
      if (seenInFile.has(key)) {
        t.dupes++;
        continue;
      }
      seenInFile.add(key);
      const text = words(`${title} ${str(raw.note)}`);
      const given = str(raw.imageUrl);
      prepared.push({
        url: u.href,
        title,
        source: shop.source,
        sourceName: shop.sourceName,
        externalId,
        country: shop.country ?? null,
        price: parsePrice(raw.price, shop.currency ?? "USD"),
        category: categoryFor(str(raw.category), text, validCategories),
        theme: themeFor(str(raw.theme), text),
        imageUrl: /^https?:\/\//i.test(given) ? given : null,
      });
    }

    // Skip ones already known before spending a page fetch on their image.
    const known = await prisma.queueItem.findMany({
      where: {
        OR: prepared.map((p) => ({
          source: p.source as never,
          externalId: p.externalId,
        })),
      },
      select: { source: true, externalId: true },
    });
    const knownKeys = new Set(known.map((k) => `${k.source}|${k.externalId}`));
    const knownUrls = new Set(
      (
        await prisma.find.findMany({
          where: { url: { in: prepared.map((p) => p.url) } },
          select: { url: true },
        })
      ).map((f) => f.url),
    );
    const fresh = prepared.filter((p) => {
      const dupe = knownKeys.has(`${p.source}|${p.externalId}`) || knownUrls.has(p.url);
      if (dupe) t.dupes++;
      return !dupe;
    });

    await pool(fresh, IMAGE_CONCURRENCY, async (p) => {
      if (!p.imageUrl) p.imageUrl = await ogImage(p.url);
    });

    const now = new Date();
    for (const p of fresh) {
      if (!p.imageUrl) {
        t.noImage++;
        continue;
      }
      const usd = p.price ? toUsd(p.price.amount, p.price.currency) : null;
      const fp = fingerprint(p.title, usd, `${p.source}:${p.externalId}`);
      const sameThing = await prisma.queueItem.findFirst({
        where: { fingerprint: fp },
        select: { id: true },
      });
      if (sameThing) {
        t.dupes++;
        continue;
      }
      if (dryRun) {
        t.queued++;
        console.log(
          `  would queue: [${p.source}${p.sourceName ? `: ${p.sourceName}` : ""}] ${p.category}` +
            `${p.theme ? ` / ${p.theme}` : ""} · ${p.price ? p.price.text : "no price"}` +
            `${usd != null && p.price?.currency !== "USD" ? ` (~$${usd})` : ""} · ${p.title.slice(0, 70)}`,
        );
        continue;
      }
      try {
        const data = {
          url: p.url,
          title: p.title,
          priceUsd: usd,
          priceText: p.price && p.price.currency !== "USD" ? p.price.text : null,
          country: p.country,
          abroad: !!p.country && p.country !== "US",
          imageUrl: p.imageUrl,
          category: p.category as never,
          fingerprint: fp,
          sourceName: p.sourceName,
          theme: p.theme,
        };
        await prisma.queueItem.upsert({
          where: { source_externalId: { source: p.source as never, externalId: p.externalId } },
          create: {
            ...data,
            source: p.source as never,
            externalId: p.externalId,
            status: "QUEUED",
            queuedAt: now,
            firstSeenAt: now,
            lastSeenAt: now,
          },
          update: { lastSeenAt: now }, // raced with another run: leave its decision alone
        });
        t.queued++;
      } catch (e) {
        t.errors++;
        console.error(`  ${file}: couldn't queue ${p.url}: ${(e as Error).message.split("\n")[0]}`);
      }
    }

    console.log(
      `${file}: read ${t.read}, queued ${t.queued}, dupes ${t.dupes}, no image ${t.noImage}, errors ${t.errors}`,
    );
    for (const k of Object.keys(all) as (keyof Totals)[]) all[k] += t[k];
    if (!dryRun) {
      mkdirSync(join(INBOX, "done"), { recursive: true });
      renameSync(path, join(INBOX, "done", basename(file)));
    }
  }

  console.log(
    `${dryRun ? "[dry run] " : ""}Total: read ${all.read}, queued ${all.queued}, dupes ${all.dupes}, ` +
      `no image ${all.noImage}, errors ${all.errors}` +
      (badFiles ? `, ${badFiles} unreadable file(s) left in the inbox` : ""),
  );
  await prisma.$disconnect();
  if (badFiles) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
