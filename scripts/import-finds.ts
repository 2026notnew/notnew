/**
 * Load the daily finds files into the approval queue (/admin/queue).
 * Nothing goes public: items land as QUEUED and wait for approve or skip.
 * Plain HTTP and string rules; no AI anywhere.
 *
 * Input: ~/notnew-server/inbox/finds-*.json, each an array of
 *   { url, title, note?, price, shop, category?, imageUrl?, theme?, country?, location?, endsAt? }
 * endsAt (ISO time) is an auction's close: refused if already past, else kept to Find.expiresAt,
 * and the daily check marks the find Too Late when it passes (docs/auction-end-times.md).
 * Rules (shop -> source, keywords -> category/theme, currency rates):
 *   config/import-finds.json
 * Each file is moved to inbox/done/ once read.
 *
 * Usage: npx tsx scripts/import-finds.ts [--dry-run] [--inbox DIR] [--no-describe]
 * After importing, writes descriptions for queued items that have none (describeQueued;
 * DESCRIBE_PER_RUN caps a run, default 500).
 */
import { importerSpam } from "../src/lib/spam";
import { currencyForCountry, parsePrice } from "../src/lib/money";
import dotenv from "dotenv";
import { readFileSync, readdirSync, mkdirSync, renameSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import {
  imageFromPage,
  shopifyCatalog,
  sellerTextFromPage,
  shopifyText,
  shopifyHandle,
  shopifyImage,
  shopifyJsUrl,
  type NoImageWhy,
} from "../src/lib/ingest/page-images";
import { externalIdFor, unwrapDoubledUrl } from "../src/lib/ingest/find-url";
import { withPosterRules, words as guardWords } from "../src/lib/posters";
import { brandAdRoute } from "../src/lib/brand-ads";
import { carBrandRoute } from "../src/lib/car-brands";
import { categoryPassRoute } from "../src/lib/category-pass";
import { curiositiesRoute } from "../src/lib/curiosities-rules";
import { matchesAny } from "../src/lib/keywords";
import { guessCondition } from "../src/lib/condition";
import { isSneaker, sneakerVerdict } from "../src/lib/sneakers";
import { checkRule, imageKey, moderate, verdictFor, type ModerationVerdict } from "../src/lib/sourcing/moderate";
import { logModeration, type ModerationEntry } from "../src/lib/moderation-log";
import { inferCountry } from "../src/lib/country";
import { fillsCanvas, probeImageSizeTwice, type Canvas, type ImageSize } from "../src/lib/image-size";
import { currentThemes, routeToThemed } from "../src/lib/children";
import { modelFields, modelsOf } from "../src/lib/models";
import { loadModels } from "../src/lib/models-db";
import { loadThemes } from "../src/lib/themes-db";
import { VOICE_BY_ID, cleanDescription, looksLikeMeta, wordCount } from "../src/lib/sourcing/voices";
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
  country?: unknown;
  location?: unknown;
  featured?: unknown; // true = the finder suggests featuring it; Chris decides on approve
  featuredReason?: unknown; // one line on why
  description?: unknown; // written by the finder in `voice` (src/lib/sourcing/voices.ts)
  voice?: unknown;
  format?: unknown; // AUCTION or FIXED; an item with endsAt is an auction
  endsAt?: unknown; // an auction's close (ISO time), read from the listing page; an ended one is refused
};

/** The finder's own description, if it reads like one in a known voice. */
function finderDescription(raw: InboxItem): { description: string; voice: string } | null {
  const voice = str(raw.voice);
  const text = cleanDescription(str(raw.description), 2400);
  if (!VOICE_BY_ID.has(voice) || wordCount(text) < 30 || looksLikeMeta(text)) return null;
  return { description: text, voice };
}
type ShopRule = { source: string; match: string[]; currency?: string; country?: string };
type Rules = {
  usdPer: Record<string, number>;
  heroImage?: Canvas;
  shopCountries?: Record<string, string>;
  shops: ShopRule[];
  categories: { category: string; keywords: string[]; overridesCuriosities?: boolean }[];
  labels?: Record<string, string>;
  themes: { theme: string; keywords: string[] }[];
};

const IMAGE_TIMEOUT_MS = 15_000;
// One request at a time per shop, a short pause between them; shops run side by side.
const PER_HOST_PAUSE_MS = 1_500;
const HOSTS_AT_ONCE = 6;
const RETRY_429_DEFAULT_MS = 20_000;
const RETRY_429_MAX_MS = 60_000;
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


function shopFor(shop: string, url: URL): ShopRule & { sourceName: string | null } {
  const hay = `${shop.toLowerCase()} ${url.hostname.toLowerCase()}`;
  const rule = RULES.shops.find((r) => r.match.some((m) => hay.includes(m.toLowerCase())));
  return rule
    ? { ...rule, sourceName: null }
    : { source: "OTHER", match: [], sourceName: shop || url.hostname.replace(/^www\./, "") };
}

// Shops park "price on request" items at a dummy (1,000,000 / 9,999,999 / 1,000,000,000), and
// Shopify Markets converts it, so Halmo's EUR 1,000,000 arrived as USD 1,082,801. Only vehicles
// have really been over $1M (a $3.2M Bugatti); anything else that high is held back unpriced.
const PRICE_CAP_USD = 1_000_000;
const VEHICLE_CAP_USD = 20_000_000;
function isPlaceholderPrice(amount: number, usd: number | null, category: string): boolean {
  if (amount >= 1_000_000 && /^(10+|9+)$/.test(String(Math.round(amount)))) return true;
  return usd != null && usd > (["AUTOMOTIVE", "CARS", "MOTORCYCLES", "NAUTICAL"].includes(category) ? VEHICLE_CAP_USD : PRICE_CAP_USD);
}

function toUsd(amount: number, currency: string): number | null {
  const rate = RULES.usdPer[currency.toUpperCase()];
  return rate ? Math.round(amount * rate * 100) / 100 : null;
}

const CATEGORY_LABELS: Record<string, string> = {};
// The site's own label paths ("clothing & jewelry > women's > dresses & suits") -> key.
const TREE_PATHS: Record<string, string> = {};

/** A label path compared loosely: case, accents, curly apostrophes and commas don't count. */
function pathKey(parts: string[]): string {
  return parts
    .map((p) => p.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/,/g, "").replace(/\s+/g, " ").trim().toLowerCase())
    .join(" > ");
}

function chosenCategory(given: string, valid: Set<string>): string | null {
  // Finders send shop breadcrumbs ("Automobilia > Motorsport > Helmets"); the longest listed prefix wins.
  // Not a lone first segment: "Sports > Fishing" must not become Sports.
  const parts = given.trim().toLowerCase().split(/\s*>\s*/);
  for (let n = parts.length; n >= Math.min(2, parts.length); n--) {
    const label = RULES.labels?.[parts.slice(0, n).join(" > ")];
    if (label && valid.has(label)) return label;
  }
  // Then the site's own tree: "Toys & Games > Trains > Lionel" is that category even when
  // the finder's spelling differs a little; a deeper breadcrumb lands on its nearest node.
  for (let n = parts.length; n >= Math.min(2, parts.length); n--) {
    const key = TREE_PATHS[pathKey(parts.slice(0, n))];
    if (key && valid.has(key)) return key;
  }
  const key = given.toUpperCase().replace(/[^A-Z]+/g, "_").replace(/^_|_$/g, "");
  if (valid.has(key)) return key;
  return CATEGORY_LABELS[given.trim().toLowerCase()] ?? null;
}

function categoryFor(given: string, text: string, valid: Set<string>): string {
  const chosen = chosenCategory(given, valid);
  if (chosen && chosen !== "CURIOSITIES") return chosen;
  for (const r of RULES.categories) {
    // A finder's "Curiosities" is usually a shrug; only rules marked overridesCuriosities may correct it.
    if (chosen && !r.overridesCuriosities) continue;
    if (valid.has(r.category) && matchesAny(text, r.keywords)) return r.category;
  }
  return "CURIOSITIES";
}

function themeFor(given: string, text: string): string | null {
  if (given) return given.toLowerCase();
  for (const r of currentThemes()) {
    if (matchesAny(text, r.keywords)) return r.theme;
  }
  return null;
}

type Fetched = { status: number; body: string; finalUrl: string } | null;

const UV = process.env.UV_BIN ?? join(homedir(), ".local", "bin", "uv");
const BROWSER_FETCH = join(__dirname, "browser-fetch.py");
// Statuses that usually mean a bot wall rather than a real answer.
const REFUSED = new Set([401, 403, 406, 429, 503]);
let browserFetches = 0;
let browserRescues = 0;
let sellerTexts = 0;

/** The same GET through curl-cffi impersonating Chrome; null if that fails too. */
function browserGet(url: string, accept: string): Promise<Fetched> {
  browserFetches++;
  return new Promise((resolve) => {
    execFile(UV, ["run", "--quiet", "--script", BROWSER_FETCH, url, accept], { timeout: 40_000, maxBuffer: 16 << 20 }, (err, out) => {
      if (err) return resolve(null);
      try {
        const r = JSON.parse(out) as Fetched;
        if (r && r.status === 200) browserRescues++;
        resolve(r);
      } catch {
        resolve(null);
      }
    });
  });
}

/** GET, retried as Chrome when the shop refuses Node's fetch. */
async function get(url: string, accept: string): Promise<Fetched> {
  // Shopify answers Node's TLS fingerprint with 429/403 long before it limits a
  // browser, so a refusal goes straight to the Chrome fetch instead of waiting.
  const r = await nodeGet(url, accept, false);
  if (r && !REFUSED.has(r.status)) return r;
  const b = await browserGet(url, accept);
  if (b && b.status !== 429) return b;
  return nodeGet(url, accept);
}

/** GET with one retry after a 429, waiting what Retry-After asks (capped). */
async function nodeGet(url: string, accept: string, retry429 = true): Promise<Fetched> {
  for (let attempt = 0; attempt < (retry429 ? 2 : 1); attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en-US,en;q=0.9" },
        redirect: "follow",
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      });
      if (res.status === 429 && retry429 && attempt === 0) {
        const ra = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, RETRY_429_MAX_MS) : RETRY_429_DEFAULT_MS);
        continue;
      }
      return { status: res.status, body: (await res.text()).slice(0, 4_000_000), finalUrl: res.url || url };
    } catch {
      return null;
    }
  }
  return null;
}

function whyText(w: Partial<Record<NoImageWhy, number>>): string {
  return Object.entries(w)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The listing's photo: Shopify product JSON first (for /products/ URLs), then
 * the page's og:image, then its JSON-LD Product image. Requests to one host
 * are made by the caller one at a time; `pause` spaces out the second one.
 */
async function findImage(
  pageUrl: string,
  pause: () => Promise<void>,
): Promise<({ image: string } | { why: NoImageWhy }) & { text?: string | null }> {
  const js = shopifyJsUrl(pageUrl);
  if (js) {
    const r = await get(js, "application/json");
    if (r && r.status === 200) {
      let body: unknown = null;
      try {
        body = JSON.parse(r.body);
      } catch {}
      const image = shopifyImage(body, pageUrl);
      if (image) return { image, text: shopifyText(body) };
    }
    await pause();
  }
  const r = await get(pageUrl, "text/html,application/xhtml+xml");
  if (!r) return { why: "no response" };
  const got = imageFromPage(r.status, r.body, r.finalUrl);
  return "image" in got ? { ...got, text: sellerTextFromPage(r.body) } : got;
}

/**
 * Fill in missing photos. Items are grouped by host: each host's items go one
 * after another with a pause between requests, and up to HOSTS_AT_ONCE hosts
 * run in parallel. Returns why each item still has no photo.
 */
// Shopify rate-limits by IP across all its shops, so a shop's whole catalog is
// read in a few bulk requests (250 products each) instead of one per item.
const CATALOG_PAGES_MAX = 12;
type CatalogEntry = { image: string | null; text: string | null };
const catalogs = new Map<string, Promise<Map<string, CatalogEntry> | null>>();
// A shop that blocks twice in a row is left alone for the rest of the run.
const BLOCKS_BEFORE_GIVING_UP = 2;
const givenUp = new Set<string>();

function loadCatalog(origin: string): Promise<Map<string, CatalogEntry> | null> {
  let c = catalogs.get(origin);
  if (!c) {
    c = (async () => {
      const all = new Map<string, CatalogEntry>();
      for (let page = 1; page <= CATALOG_PAGES_MAX; page++) {
        if (page > 1) await sleep(PER_HOST_PAUSE_MS);
        const r = await get(`${origin}/products.json?limit=250&page=${page}`, "application/json");
        if (!r || r.status !== 200) return page === 1 ? null : all;
        let body: unknown = null;
        try {
          body = JSON.parse(r.body);
        } catch {
          return page === 1 ? null : all;
        }
        const got = shopifyCatalog(body, origin);
        for (const [k, v] of got) all.set(k, v);
        if (got.size < 250) break;
      }
      return all;
    })();
    catalogs.set(origin, c);
  }
  return c;
}

async function fillImages<T extends { url: string; imageUrl: string | null; sellerText: string | null }>(
  items: T[],
): Promise<Map<T, NoImageWhy>> {
  const why = new Map<T, NoImageWhy>();
  const byHost = new Map<string, T[]>();
  for (const it of items) {
    if (it.imageUrl) continue;
    const host = new URL(it.url).hostname.replace(/^www\./, "");
    byHost.set(host, [...(byHost.get(host) ?? []), it]);
  }
  const hosts = [...byHost.values()];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(HOSTS_AT_ONCE, hosts.length) }, async () => {
      while (next < hosts.length) {
        const all = hosts[next++];
        const host = new URL(all[0].url).hostname;
        let queue = all;
        if (all.some((it) => shopifyJsUrl(it.url)) && !givenUp.has(host)) {
          const cat = await loadCatalog(new URL(all[0].url).origin);
          if (cat) {
            for (const it of all) {
              const e = cat.get(shopifyHandle(it.url) ?? "");
              if (e?.image) it.imageUrl = e.image;
              if (e?.text) it.sellerText = e.text;
            }
            queue = all.filter((it) => !it.imageUrl);
          }
          await sleep(PER_HOST_PAUSE_MS);
        }
        let blocks = 0;
        for (let k = 0; k < queue.length; k++) {
          if (givenUp.has(host)) {
            why.set(queue[k], "blocked");
            continue;
          }
          if (k > 0) await sleep(PER_HOST_PAUSE_MS);
          const r = await findImage(queue[k].url, () => sleep(PER_HOST_PAUSE_MS));
          if ("image" in r) {
            queue[k].imageUrl = r.image;
            queue[k].sellerText = r.text ?? null;
            blocks = 0;
          } else {
            why.set(queue[k], r.why);
            blocks = r.why === "blocked" ? blocks + 1 : 0;
            if (blocks >= BLOCKS_BEFORE_GIVING_UP) givenUp.add(host);
          }
        }
      }
    }),
  );
  return why;
}

type Totals = { read: number; queued: number; dupes: number; refused: number; noImage: number; tooSmall: number; errors: number };

/** Pixel sizes of the chosen photos, a few at a time; null where unreadable. */
async function photoSizes<T extends { imageUrl: string | null }>(items: T[]): Promise<Map<T, ImageSize | null>> {
  const out = new Map<T, ImageSize | null>();
  let k = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (k < items.length) {
        const it = items[k++];
        if (it.imageUrl) out.set(it, await probeImageSizeTwice(it.imageUrl, { userAgent: UA }));
      }
    }),
  );
  return out;
}

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  // Today's ECB rates (scripts/refresh-fx.ts) over the fixed ones in the rules.
  for (const r of await prisma.fxRate.findMany()) RULES.usdPer[r.currency] = r.usdPer;
  await loadThemes(prisma, { fresh: true });
  const modelRules = await loadModels(prisma, { fresh: true });
  const themed = await prisma.category.findMany({ where: { theme: { not: null } }, select: { key: true, theme: true, parentKey: true } });
  const { fingerprint } = await import("../src/lib/sourcing/filters");
  const { SourceSite } = await import("@prisma/client");
  const categories = await prisma.category.findMany({ select: { key: true, slug: true, label: true, parentKey: true } });
  const validCategories = new Set<string>(categories.map((c) => c.key));
  const validSources = new Set<string>(Object.values(SourceSite));
  const byKey = new Map(categories.map((c) => [c.key, c]));
  for (const c of categories) {
    CATEGORY_LABELS[c.label.toLowerCase()] = c.key;
    CATEGORY_LABELS[c.slug] = c.key;
    const labels: string[] = [];
    for (let at: typeof c | undefined = c; at; at = at.parentKey ? byKey.get(at.parentKey) : undefined) labels.unshift(at.label);
    TREE_PATHS[pathKey(labels)] = c.key;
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

  const all: Totals = { read: 0, queued: 0, dupes: 0, refused: 0, noImage: 0, tooSmall: 0, errors: 0 };
  // Per shop: photos looked for, found, and why the rest had none.
  const hostStats: Record<string, { tried: number; got: number; why: Partial<Record<NoImageWhy, number>> }> = {};
  let badFiles = 0;
  for (const file of files) {
    const path = join(INBOX, file);
    const t: Totals = { read: 0, queued: 0, dupes: 0, refused: 0, noImage: 0, tooSmall: 0, errors: 0 };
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
      subcategories: string[];
      alsoIn: string[];
      theme: string | null;
      imageUrl: string | null;
      sellerText: string | null;
      suggestedFeatured: boolean;
      featuredReason: string | null;
      written: { description: string; voice: string } | null;
      endsAt: Date | null;
      listingFormat: string | null;
      note: string;
      rawCategory: string;
      hold: ModerationVerdict | null;
    };
    const blocked: ModerationEntry[] = [];
    const block = (p: { url: string; title: string; sourceName: string | null }, v: ModerationVerdict) => {
      t.refused++;
      console.log(`  refused (${v.reason}) · ${p.title.slice(0, 70)} · ${p.url}`);
      blocked.push({ action: "rule_block", kind: "import", url: p.url, title: p.title, shop: p.sourceName, ruleId: v.ruleId, reason: v.reason });
    };
    const prepared: Prepared[] = [];
    const seenInFile = new Set<string>();
    for (const raw of items) {
      const url = unwrapDoubledUrl(str(raw?.url));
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
      const endsAtRaw = str(raw.endsAt);
      const endsAt = endsAtRaw && !Number.isNaN(Date.parse(endsAtRaw)) ? new Date(endsAtRaw) : null;
      if (endsAt && endsAt.getTime() <= Date.now()) {
        t.refused++;
        console.log(`  refused (auction already ended ${endsAt.toISOString()}) · ${title.slice(0, 70)} · ${url}`);
        continue;
      }
      // The guards' words(), which folds accents, so "Grøndahl" and "grondahl" match alike.
      const text = guardWords(`${title} ${str(raw.note)}`);
      const given = str(raw.imageUrl);
      const hostCountry = RULES.shopCountries?.[u.hostname.replace(/^www\./, "")];
      const price = parsePrice(raw.price, shop.currency ?? currencyForCountry(hostCountry, RULES.usdPer) ?? "USD");
      prepared.push({
        url: u.href,
        title,
        source: shop.source,
        sourceName: shop.sourceName,
        externalId,
        country: inferCountry({ given: raw.country, shop: shop.country ?? hostCountry, place: str(raw.location), url: u.href, currency: price?.currency }),
        price,
        theme: themeFor(str(raw.theme), text),
        ...withPosterRules(categoryFor(str(raw.category), text, validCategories), {
          title,
          note: str(raw?.note),
          url,
          theme: themeFor(str(raw.theme), text),
        }, categoryFor(str(raw.category), text, validCategories) !== "CURIOSITIES"),
        imageUrl: /^https?:\/\//i.test(given) ? given : null,
        sellerText: null,
        suggestedFeatured: raw.featured === true,
        featuredReason: raw.featured === true ? str(raw.featuredReason).replace(/\s+/g, " ").slice(0, 200) || null : null,
        written: finderDescription(raw),
        endsAt,
        listingFormat: endsAt ? "AUCTION" : /^(auction|fixed)$/i.test(str(raw.format)) ? str(raw.format).toUpperCase() : null,
        note: str(raw.note),
        rawCategory: str(raw.category),
        hold: null,
        alsoIn: [],
      });
    }

    // A Curiosities item whose theme now has its own category goes there.
    for (const p of prepared) p.category = routeToThemed(p.category, p, themed);

    // A maker's ad or dealer sign goes to Advertising & Signs > <maker>, cross-listed to the maker.
    for (const p of prepared) {
      const b = brandAdRoute(p.category, p, validCategories);
      if (b.rule) Object.assign(p, { category: b.category, alsoIn: b.alsoIn });
    }

    // The category pass's subcategories (Wrenches, Vespa, Lenses > Leica ...): same title-word rules as the one-off move.
    for (const p of prepared) {
      const v = categoryPassRoute(p.category, p.title, validCategories);
      if (v.rule) p.category = v.category;
    }

    // Still Curiosities after every rule above: the shop-and-title rules (src/lib/curiosities-rules.ts) place what the finder left unlabeled.
    for (const p of prepared) {
      if (p.category !== "CURIOSITIES") continue;
      const c = curiositiesRoute(p.title, p.sourceName ?? p.source, validCategories);
      if (c) p.category = c.category;
    }

    // A car goes to its brand under Cars; brochures, badges and parts stay put and are listed in the brand too.
    for (const p of prepared) {
      const v = carBrandRoute(p.category, p.title, validCategories);
      if (v.rule) Object.assign(p, { category: v.category, alsoIn: [...new Set([...p.alsoIn, ...v.alsoIn])] });
    }

    // config/moderation-rules.json, before any page fetch: block rules refuse, review rules hold.
    const ruleFor = (p: Prepared, extra: { sellerText?: string | null; imageUrl?: string | null } = {}) =>
      moderate({ title: p.title, note: p.note, rawCategory: p.rawCategory, category: p.category, url: p.url, shop: p.sourceName, ...extra });
    for (let i = prepared.length - 1; i >= 0; i--) {
      const v = ruleFor(prepared[i], { imageUrl: prepared[i].imageUrl });
      if (v?.action === "block") {
        block(prepared[i], v);
        prepared.splice(i, 1);
      } else prepared[i].hold = v ?? importerSpam(prepared[i]);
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

    const needPhoto = fresh.filter((p) => !p.imageUrl);
    const noImageWhy = await fillImages(fresh);
    for (const p of needPhoto) {
      const h = (hostStats[new URL(p.url).hostname.replace(/^www\./, "")] ??= { tried: 0, got: 0, why: {} });
      h.tried++;
      if (p.imageUrl) h.got++;
    }
    const fileWhy: Partial<Record<NoImageWhy, number>> = {};
    const canvas = RULES.heroImage;
    const sizes = canvas ? await photoSizes(fresh.filter((p) => p.imageUrl)) : new Map();

    // P1: one photo on several listings is a shop logo or placeholder, not the item.
    const shared = checkRule("sharedImage");
    const imageUses = new Map<string, number>();
    if (shared) {
      const keys = fresh.map((p) => imageKey(p.imageUrl)).filter((k): k is string => !!k);
      for (const k of keys) imageUses.set(k, (imageUses.get(k) ?? 0) + 1);
      if (keys.length) {
        const rows = await prisma.$queryRaw<{ k: string; n: bigint }[]>`
          select split_part(lower("imageUrl"), '?', 1) as k, count(*) as n from "QueueItem"
          where split_part(lower("imageUrl"), '?', 1) = any(${[...new Set(keys)]}) group by 1`;
        for (const r of rows) imageUses.set(r.k, (imageUses.get(r.k) ?? 0) + Number(r.n));
      }
    }
    const unreadable = checkRule("imageUnreadable");

    const now = new Date();
    for (const p of fresh) {
      if (!p.imageUrl) {
        t.noImage++;
        const w = noImageWhy.get(p) ?? "no response";
        const h = hostStats[new URL(p.url).hostname.replace(/^www\./, "")];
        if (h) h.why[w] = (h.why[w] ?? 0) + 1;
        fileWhy[w] = (fileWhy[w] ?? 0) + 1;
        continue;
      }
      // The shop's own description and the final photo arrive now; they can show what the title doesn't.
      const late = ruleFor(p, { sellerText: p.sellerText, imageUrl: p.imageUrl });
      if (late?.action === "block") {
        block(p, late);
        continue;
      }
      const uses = imageUses.get(imageKey(p.imageUrl) ?? "") ?? 0;
      if (shared && uses >= (shared.minShared ?? 3)) {
        const v = verdictFor(shared, `${uses} listings`);
        if (v.action === "block") {
          block(p, v);
          continue;
        }
        p.hold ??= v;
      }
      p.hold ??= late;
      const size = sizes.get(p);
      if (canvas && unreadable && sizes.has(p) && size === null) p.hold ??= verdictFor(unreadable);
      if (canvas && size && !fillsCanvas(size, canvas)) {
        t.tooSmall++;
        console.log(`  image too small: ${size.width}x${size.height} (need ${canvas.minWidth}x${canvas.minHeight}) · ${p.title.slice(0, 60)} · ${p.url}`);
        continue;
      }
      if (p.price && isPlaceholderPrice(p.price.amount, toUsd(p.price.amount, p.price.currency), p.category)) {
        console.log(`  placeholder price dropped (${p.price.text}) · ${p.title.slice(0, 70)} · ${p.url}`);
        p.price = null;
      }
      if (p.category === "CLOTHING_FOOTWEAR_SNEAKERS" || isSneaker(p.title)) {
        const v = sneakerVerdict({ title: p.title, sellerText: p.sellerText, url: p.url, condition: guessCondition(p.title, p.sellerText) }, new Date().getFullYear());
        if (!v.ok) {
          t.refused++;
          console.log(`  refused (sneaker: ${v.why}) · ${p.title.slice(0, 70)} · ${p.url}`);
          continue;
        }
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
        if (p.sellerText) sellerTexts++;
        console.log(
          `  would queue: [${p.source}${p.sourceName ? `: ${p.sourceName}` : ""}] ${p.category}${p.subcategories.length ? `>${p.subcategories.join("+")}` : ""}` +
            `${p.theme ? ` / ${p.theme}` : ""} · ${p.price ? p.price.text : "no price"}` +
            `${usd != null && p.price?.currency !== "USD" ? ` (~$${usd})` : ""} · ${p.title.slice(0, 70)}` +
            (p.suggestedFeatured ? ` · suggested feature${p.featuredReason ? `: ${p.featuredReason}` : ""}` : "") +
            (p.written ? ` · written by ${p.written.voice}, ${wordCount(p.written.description)} words` : "") +
            (p.hold ? ` · HOLD ${p.hold.reason}` : ""),
        );
        continue;
      }
      try {
        const data = {
          endsAt: p.endsAt,
          listingFormat: p.listingFormat,
          url: p.url,
          title: p.title,
          priceUsd: usd,
          priceText: p.price && p.price.currency !== "USD" ? p.price.text : null,
          ...modelFields(modelsOf(p.category, p.title, modelRules)),
          priceAmount: p.price?.amount ?? null,
          priceCurrency: p.price?.currency.toUpperCase() ?? null,
          country: p.country,
          abroad: !!p.country && p.country !== "US",
          imageUrl: p.imageUrl,
          sellerText: p.sellerText,
          condition: guessCondition(p.title, p.sellerText),
          category: p.category as never,
          subcategories: p.subcategories,
          alsoIn: p.alsoIn,
          fingerprint: fp,
          sourceName: p.sourceName,
          theme: p.theme,
          suggestedFeatured: p.suggestedFeatured,
          featuredReason: p.featuredReason,
          description: p.written?.description ?? null,
          voice: p.written?.voice ?? null,
          ruleId: p.hold?.ruleId ?? null,
          holdReason: p.hold?.reason ?? null,
        };
        await prisma.queueItem.upsert({
          where: { source_externalId: { source: p.source as never, externalId: p.externalId } },
          create: {
            ...data,
            source: p.source as never,
            externalId: p.externalId,
            status: "QUEUED",
            origin: "AUTOMATED",
            queuedAt: now,
            firstSeenAt: now,
            lastSeenAt: now,
          },
          update: { lastSeenAt: now }, // raced with another run: leave its decision alone
        });
        t.queued++;
        if (p.sellerText) sellerTexts++;
      } catch (e) {
        t.errors++;
        console.error(`  ${file}: couldn't queue ${p.url}: ${(e as Error).message.split("\n")[0]}`);
      }
    }

    console.log(
      `${file}: read ${t.read}, queued ${t.queued}, dupes ${t.dupes}, refused ${t.refused}, no image ${t.noImage}` +
        (t.noImage ? ` (${whyText(fileWhy)})` : "") +
        `, image too small ${t.tooSmall}` +
        `, errors ${t.errors}`,
    );
    for (const k of Object.keys(all) as (keyof Totals)[]) all[k] += t[k];
    if (!dryRun) await logModeration(prisma, { id: null, username: "importer" }, blocked);
    if (!dryRun) {
      mkdirSync(join(INBOX, "done"), { recursive: true });
      renameSync(path, join(INBOX, "done", basename(file)));
    }
  }

  console.log(
    `${dryRun ? "[dry run] " : ""}Total: read ${all.read}, queued ${all.queued}, dupes ${all.dupes}, refused ${all.refused}, ` +
      `no image ${all.noImage}, image too small ${all.tooSmall}, errors ${all.errors}` +
      (badFiles ? `, ${badFiles} unreadable file(s) left in the inbox` : ""),
  );
  console.log(`Seller descriptions kept for the writers: ${sellerTexts} of ${all.queued} queued`);
  if (browserFetches) console.log(`Fetched as Chrome after a refusal: ${browserFetches} pages, ${browserRescues} got through`);
  const zero = Object.entries(hostStats).filter(([, h]) => h.tried > 0 && h.got === 0);
  if (zero.length) {
    console.log("Shops that gave no photos this run:");
    for (const [host, h] of zero.sort((a, b) => b[1].tried - a[1].tried)) {
      console.log(`  ${host}: 0 of ${h.tried} (${whyText(h.why)})`);
    }
  }
  if (!dryRun && all.queued) {
    const { assignModels } = await import("../src/lib/models-db");
    console.log(`Model and style chips: ${await assignModels(prisma)} items updated`);
  }
  // Covers every queued item still without one, so a call that failed on an earlier import is retried here.
  if (!dryRun && !process.argv.includes("--no-describe")) {
    const { describeQueued, descriptionsEnabled } = await import("../src/lib/sourcing/describe");
    if (descriptionsEnabled()) {
      const limit = Number(process.env.DESCRIBE_PER_RUN) || 500;
      const d = await describeQueued({ limit, log: (l) => console.log(l) });
      console.log(`Descriptions written on import: ${d.written}, failed ${d.failed} (retried next run)`);
    }
  }
  await prisma.$disconnect();
  if (badFiles) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
