/**
 * The lean finder: a day's finds from good shops' own listing pages, by plain
 * HTTP and rules. A model is used only for the few-word note and the category
 * of items already chosen (src/lib/lean/caption.ts).
 *
 * Shops and settings: config/lean-finder.json. How it works: docs/lean-finder.md.
 *
 *   tsx scripts/lean-finds.ts                 dry run: writes finder/lean/dry, sends nothing
 *   tsx scripts/lean-finds.ts --only HOST     just that shop, to try a new entry (no model calls)
 *   tsx scripts/lean-finds.ts --no-ai         no model calls: shop's own category, no notes
 *   tsx scripts/lean-finds.ts --config FILE   other settings or shops, to experiment
 *   tsx scripts/lean-finds.ts --out DIR --save  for the nightly job: writes finds to DIR and remembers them
 */
import Anthropic from "@anthropic-ai/sdk";
import dotenv from "dotenv";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { newestFirst, retryAfterMs, type ShopifyProduct } from "../src/lib/feeds/shopify";
import { isAllowed, parseRobots, type Robots } from "../src/lib/feeds/robots";
import { classifyShopPage, isAuctionLot } from "../src/lib/ingest/listing-status";
import { cleanSellerText } from "../src/lib/ingest/page-images";
import { shopRulesFor } from "../src/lib/ingest/shop-checks";
import { CAPTION_MODEL, caption, noSpend } from "../src/lib/lean/caption";
import { feedLinks, listingCards, listingLinks, plainTitle, readProductPage, sitemapUrls, wooCandidate, type Candidate, type WooProduct } from "../src/lib/lean/page";
import { chooseFeatured, enforceUsShare, exactCategory, leftOut, longestAgoFirst, pickFinds, rotate, stillNeeded, titleKey, urlKey, withoutShopName, type LeanShop, type Picked } from "../src/lib/lean/rules";
import { convert, type Rates } from "../src/lib/money";
import { moderate } from "../src/lib/sourcing/moderate";
dotenv.config({ path: ".env.local", quiet: true });

type Settings = {
  userAgent: string;
  target: number;
  maxPerShop: number;
  minUsShare: number;
  minPriceUsd: number;
  maxFeaturedPerDay: number;
  maxModelUsdPerRun: number;
  pauseMs: number;
  shopsAtOnce: number;
  pagesPerShop: number;
  feedPages: number;
  secondsPerShop: number;
  shopifyRefusalsBeforeStopping: number;
  rereadAfterDays: number;
};
const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const CFG: { settings: Settings; shops: LeanShop[] } = JSON.parse(readFileSync(opt("--config") ?? join(__dirname, "..", "config", "lean-finder.json"), "utf8"));
const S = CFG.settings;
const ONLY = opt("--only")?.replace(/^www\./, "");
const SAVE = args.includes("--save");
const USE_AI = !args.includes("--no-ai") && !ONLY;
const HOME = process.env.NOTNEW_HOME ?? join(homedir(), "notnew-server");
const WORK = join(HOME, "finder", "lean");
const OUT = opt("--out") ?? join(WORK, "dry");
const STATE = join(WORK, "state.json");

const started = new Date();
// The site's day, not UTC's: an evening run belongs to that evening.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(started);
const dayNumber = Math.floor(Date.parse(today) / 864e5);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const bare = (h: string) => h.replace(/^www\./, "").toLowerCase();

// ---------------------------------------------------------------- Fetching

type Got = { status: number; body: string; url: string; retryAfter: string | null };
class Refused extends Error {}

/** Did the shop decline? An ordinary page that merely loads a captcha script for its contact form doesn't count. */
function refusal(g: Got): boolean {
  if ([401, 403, 429, 430, 503].includes(g.status) || g.status >= 520) return true;
  if (g.status !== 200 || !/^\s*</.test(g.body)) return false;
  const v = classifyShopPage(200, g.url, g.url, g.body);
  return v.state === "unknown" && !!v.blocked;
}

/** One shop's visitor: robots.txt obeyed, one request at a time with a pause, one retry after a 429. */
class Visitor {
  private robots: Robots | null = null;
  private last = 0;
  requests = 0;
  constructor(private origin: string, private deadline: number, private spaced: <T>(fn: () => Promise<T>) => Promise<T>) {}

  private async raw(url: string): Promise<Got> {
    const pause = Math.max(S.pauseMs, Math.min(this.robots?.crawlDelaySec ?? 0, 30) * 1000);
    await sleep(Math.max(0, this.last + pause - Date.now()));
    return this.spaced(async () => {
      this.last = Date.now();
      this.requests++;
      const res = await fetch(url, {
        headers: { "User-Agent": S.userAgent, // Some shop software answers with JSON instead of the page if JSON is asked for at all.
          Accept: /\.json|\/wp-json\//.test(url) ? "application/json" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(15_000),
      });
      return { status: res.status, body: await res.text(), url: res.url, retryAfter: res.headers.get("retry-after") };
    });
  }

  get timeUp(): boolean {
    return Date.now() > this.deadline;
  }

  async get(url: string): Promise<Got> {
    const u = new URL(url, this.origin);
    if (!this.robots) {
      const r = await this.raw(new URL("/robots.txt", this.origin).href);
      if (refusal(r) || r.status >= 500) throw new Refused(`robots.txt ${r.status}`);
      this.robots = r.status < 400 ? parseRobots(r.body, S.userAgent) : { rules: [], crawlDelaySec: null };
    }
    if (!isAllowed(this.robots, u.pathname + u.search)) throw new Refused(`robots.txt disallows ${u.pathname}`);
    let got = await this.raw(u.href);
    if (got.status === 429) {
      const wait = retryAfterMs(got.retryAfter, new Date(), 30_000, 120_000);
      if (Date.now() + wait < this.deadline) {
        await sleep(wait);
        got = await this.raw(u.href);
      }
    }
    if (refusal(got)) throw new Refused(`${u.pathname} answered ${got.status}`);
    return got;
  }
}

// Shopify counts requests per visitor across all its shops, so those take turns.
let shopifyGate: Promise<unknown> = Promise.resolve();
const shopifyTurn = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = shopifyGate.then(fn, fn);
  shopifyGate = run.catch(() => {}).then(() => sleep(S.pauseMs));
  return run;
};
let shopifyRefusals = 0;

// ---------------------------------------------------------------- One shop

type ShopResult = { shop: LeanShop; outcome: string; listed: number; known: number; left: Record<string, number>; items: Picked[]; requests: number; seenNow: Map<string, string> };

async function readShop(shop: LeanShop, ctx: { known: Set<string>; seen: Record<string, [string, string]>; rates: Rates }): Promise<ShopResult> {
  const r: ShopResult = { shop, outcome: "ok", listed: 0, known: 0, left: {}, items: [], requests: 0, seenNow: new Map() };
  const origin = `https://${shop.host}`;
  const most = Math.min(shop.maxPerRun ?? S.maxPerShop, S.maxPerShop);
  const v = new Visitor(origin, Date.now() + S.secondsPerShop * 1000, shop.type === "shopify" ? shopifyTurn : (fn) => fn());
  const titles = new Set<string>();
  const drop = (why: string, url?: string) => {
    r.left[why] = (r.left[why] ?? 0) + 1;
    // Feeds list everything in one answer; only pages that had to be opened are worth remembering.
    const k = url && shop.type !== "woo" && shop.type !== "shopify" && urlKey(url);
    if (k) r.seenNow.set(k, why);
  };
  const cut = shop.titleCut ? new RegExp(shop.titleCut, "gi") : null;
  const consider = (raw: Candidate) => {
    const title = withoutShopName(cut ? raw.title.replace(cut, " ").replace(/\s+/g, " ").trim() : raw.title, shop.name);
    const c = { ...raw, title: title.length >= 4 ? title : raw.title };
    const key = urlKey(c.url);
    if (!key) return;
    if (ctx.known.has(key)) return void r.known++;
    const usd = c.amount === null ? null : convert(c.amount, c.currency, "USD", ctx.rates);
    const why = leftOut(c, shop, usd, S.minPriceUsd);
    if (why) return drop(why, c.url);
    const ruled = moderate({ title: c.title, note: c.shopCategory, url: c.url, shop: shop.name, sellerText: c.sellerText, imageUrl: c.imageUrl });
    if (ruled?.action === "block") return drop(ruled.name, c.url);
    const t = titleKey(c.title);
    if (titles.has(t)) return drop("same title twice", c.url);
    titles.add(t);
    r.items.push({ ...c, shop, usd: usd! });
  };

  try {
    if (shop.type === "woo") {
      for (let page = 1; page <= S.feedPages && r.items.length < most && !v.timeUp; page++) {
        const got = await v.get(`/wp-json/wc/store/v1/products?per_page=50&orderby=date&order=desc&page=${page}`);
        if (got.status !== 200) throw new Error(`store feed answered ${got.status}`);
        const list = JSON.parse(got.body) as WooProduct[];
        r.listed += list.length;
        for (const p of list) {
          if (r.items.length >= most) break;
          const c = wooCandidate(p);
          if (c) consider(c);
          else drop("sold");
        }
        if (list.length < 50) break;
      }
    } else if (shop.type === "shopify") {
      if (shopifyRefusals >= S.shopifyRefusalsBeforeStopping) return { ...r, outcome: "not tried: Shopify is refusing today" };
      let got: Got;
      try {
        got = await v.get("/products.json?limit=250");
      } catch (e) {
        if (e instanceof Refused && /429|430|403/.test(e.message)) shopifyRefusals++;
        throw e;
      }
      shopifyRefusals = 0;
      if (got.status !== 200) throw new Error(`products.json answered ${got.status}`);
      const products = (JSON.parse(got.body) as { products?: (ShopifyProduct & { body_html?: string })[] }).products ?? [];
      r.listed = products.length;
      for (const p of newestFirst(products) as typeof products) {
        if (r.items.length >= most) break;
        const live = (p.variants ?? []).filter((x) => x.available !== false);
        // A closed auction lot still says "available", so lots are left to the nightly feed, which checks them.
        if (!p.handle || !p.title || !live.length || isAuctionLot(p)) {
          drop(live.length ? "auction" : "sold");
          continue;
        }
        const amount = Math.min(...live.map((x) => Number(x.price)).filter((n) => n > 0));
        const src = p.images?.[0]?.src ?? null;
        consider({
          url: `${origin}/products/${p.handle}`,
          title: plainTitle(p.title),
          amount: Number.isFinite(amount) ? amount : null,
          currency: shop.currency ?? "USD",
          imageUrl: src?.startsWith("//") ? `https:${src}` : src,
          sellerText: p.body_html ? cleanSellerText(p.body_html) : null,
          shopCategory: p.product_type || null,
        });
      }
    } else {
      const link = new RegExp(shop.link ?? ".", "i");
      const skip = shop.skipLink ? new RegExp(shop.skipLink, "i") : undefined;
      const links = new Set<string>();
      const listedPrice = new Map<string, string | null>();
      for (const address of shop.listing ?? []) {
        const got = await v.get(address);
        if (got.status !== 200) throw new Error(`${address} answered ${got.status}`);
        if (shop.type === "sitemap" && /<sitemapindex/i.test(got.body)) {
          const maps = sitemapUrls(got.body).map((x) => x.url);
          const goods = maps.filter((x) => /product|store|item|listing/i.test(x) && !/categor|collection|tag|image/i.test(x));
          for (const m of (goods.length ? goods : maps).slice(0, 2)) {
            const inner = await v.get(m);
            for (const x of sitemapUrls(inner.body)) if (link.test(x.url) && !skip?.test(x.url)) links.add(x.url);
          }
          continue;
        }
        if (shop.card) {
          for (const c of listingCards(got.body, got.url, new RegExp(shop.card, "gi"))) {
            links.add(c.url);
            listedPrice.set(c.url, c.price);
          }
          continue;
        }
        const found =
          shop.type === "html" ? listingLinks(got.body, got.url, link, skip)
          : shop.type === "rss" ? feedLinks(got.body)
          : sitemapUrls(got.body).map((x) => x.url).filter((x) => link.test(x) && !skip?.test(x));
        for (const l of found) links.add(l);
      }
      r.listed = links.size;
      if (!links.size) throw new Error("no listings found on the page (has it changed?)");
      const fresh = [...links].filter((l) => {
        const k = urlKey(l);
        if (!k) return false;
        if (ctx.known.has(k)) return void r.known++, false;
        const before = ctx.seen[k];
        if (before) return (r.left["left out before"] = (r.left["left out before"] ?? 0) + 1), false;
        return true;
      });
      let failures = 0;
      for (const url of fresh.slice(0, S.pagesPerShop)) {
        if (r.items.length >= most || v.timeUp) break;
        let got: Got;
        try {
          got = await v.get(url);
        } catch (e) {
          // Two refusals or timeouts in a row: leave the shop alone for the day, keeping what it gave.
          if (++failures >= 2) {
            r.outcome = `stopped early: ${(e as Error).message}`;
            break;
          }
          continue;
        }
        failures = 0;
        if (classifyShopPage(got.status, url, got.url, got.body, shopRulesFor("OTHER", url)).state === "gone") {
          drop("sold", url);
          continue;
        }
        const page = readProductPage(got.body, url, {
          currency: shop.currency ?? "USD",
          listedPrice: listedPrice.get(url),
          price: shop.price ? new RegExp(shop.price, "i") : undefined,
          title: shop.title ? new RegExp(shop.title, "i") : undefined,
          photo: shop.photo ? new RegExp(shop.photo, "i") : undefined,
        });
        if (!page) drop("unreadable page", url);
        else if (page.gone) drop("sold", url);
        else consider(page.item);
      }
    }
  } catch (e) {
    const m = (e as Error).message;
    r.outcome = e instanceof Refused ? `refused: ${m}` : `error: ${m.slice(0, 120)}`;
  }
  r.requests = v.requests;
  return r;
}

// ---------------------------------------------------------------- What we already have

type Filed = { url?: unknown; featured?: unknown };

/** Every finds file on this machine: the inbox repo, the inbox folders and this finder's own. */
function filedFinds(): { urls: string[]; featuredToday: number; files: number } {
  const urls: string[] = [];
  let featuredToday = 0;
  let files = 0;
  const walk = (dir: string, depth: number) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth > 0 && !/^(\.git|dry|node_modules)$/.test(e.name)) walk(p, depth - 1);
        continue;
      }
      if (!/^finds.*\.json$/.test(e.name)) continue;
      let list: Filed[];
      try {
        list = JSON.parse(readFileSync(p, "utf8"));
      } catch {
        console.log(`  note: couldn't read ${p}`);
        continue;
      }
      if (!Array.isArray(list)) continue;
      files++;
      for (const x of list) if (typeof x?.url === "string") urls.push(x.url);
      if (e.name.includes(today)) featuredToday += list.filter((x) => x?.featured === true).length;
    }
  };
  for (const d of ["inbox-repo", "inbox", "inbox-feeds", "finder/lean"]) walk(join(HOME, d), 3);
  return { urls, featuredToday, files };
}

/** Category paths as the live site shows them today; the last good copy if the site doesn't answer. */
async function liveTree(): Promise<string[]> {
  const copy = join(WORK, "categories.json");
  try {
    const res = await fetch("https://notnew.com/categories", { headers: { "User-Agent": S.userAgent }, signal: AbortSignal.timeout(30_000) });
    const html = res.ok ? await res.text() : "";
    const label = new Map<string, string>();
    for (const m of html.matchAll(/<a[^>]+href="\/categories\/([^"?#]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const name = plainTitle(m[2].match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? m[2]);
      if (name && !label.has(m[1])) label.set(m[1], name);
    }
    const tree = [...label.keys()].flatMap((slug) => {
      const parts = slug.split("/");
      const names = parts.map((_, i) => label.get(parts.slice(0, i + 1).join("/")));
      return names.every(Boolean) ? [names.join(" > ")] : [];
    });
    if (tree.length < 100) throw new Error(`only ${tree.length} categories on the page (status ${res.status})`);
    mkdirSync(WORK, { recursive: true });
    writeFileSync(copy, JSON.stringify(tree, null, 1));
    return tree;
  } catch (e) {
    if (!existsSync(copy)) throw new Error(`notnew.com/categories can't be read and there is no saved copy: ${(e as Error).message}`);
    console.log(`  WARNING: using the saved category list; notnew.com/categories: ${(e as Error).message}`);
    return JSON.parse(readFileSync(copy, "utf8"));
  }
}

async function inParallel<T>(list: T[], n: number, fn: (x: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      await fn(list[i], i);
    }
  }));
}

const count = <T>(list: T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

async function main() {
  console.log(`${started.toISOString()} lean finder${SAVE ? "" : " (dry run: nothing is sent)"}`);
  if (USE_AI && !process.env.ANTHROPIC_API_KEY) {
    throw new Error("no ANTHROPIC_API_KEY. Run deploy/finder/set-anthropic-key.sh (it asks for the key and hides it), or use --no-ai");
  }
  const { prisma } = await import("../src/lib/prisma");
  const [tree, queued, finds, fx] = await Promise.all([
    liveTree(),
    prisma.queueItem.findMany({ select: { externalId: true, url: true } }),
    prisma.find.findMany({ select: { url: true } }),
    prisma.fxRate.findMany(),
  ]);
  await prisma.$disconnect();
  const filed = filedFinds();
  const known = new Set<string>();
  for (const u of [...queued.map((q) => q.url), ...finds.map((f) => f.url), ...filed.urls]) {
    const k = u && urlKey(u);
    if (k) known.add(k);
  }
  const rates: Rates = { ...Object.fromEntries(fx.map((f) => [f.currency, Number(f.usdPer)])), USD: 1 };
  const state: { seen: Record<string, [string, string]>; read?: Record<string, string> } = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { seen: {} };
  const oldest = new Date(started.getTime() - S.rereadAfterDays * 864e5).toISOString().slice(0, 10);
  for (const [k, [day]] of Object.entries(state.seen)) if (day < oldest) delete state.seen[k];
  console.log(`  ${tree.length} live categories; ${known.size} listings already known (${filed.files} finds files read); ${filed.featuredToday} featured today so far`);

  const wrong = CFG.shops.filter((s) => !exactCategory(s.category, tree));
  for (const s of wrong) console.log(`  WARNING: ${s.name}: category "${s.category}" isn't on the site`);
  const on = CFG.shops.filter((s) => (ONLY ? bare(s.host) === ONLY : !s.off));
  if (!on.length) throw new Error(ONLY ? `${ONLY} is not in config/lean-finder.json` : "no shops are switched on");
  const lastRead = state.read ?? {};
  const shops = longestAgoFirst(rotate(on, dayNumber), lastRead);

  const read: ShopResult[] = new Array(shops.length);
  const found = { us: 0, abroad: 0 };
  const visit = async (i: number) => {
    if (!ONLY && !stillNeeded(found, shops[i].country, S)) return;
    read[i] = await readShop(shops[i], { known, seen: state.seen, rates });
    found[shops[i].country === "US" ? "us" : "abroad"] += read[i].items.length;
  };
  const isShopify = (i: number) => shops[i].type === "shopify";
  const order = shops.map((_, i) => i);
  // Shopify shops take turns anyway; in their own lane they don't hold up the rest.
  await Promise.all([
    inParallel(order.filter((i) => !isShopify(i)), S.shopsAtOnce, visit),
    inParallel(order.filter(isShopify), 1, visit),
  ]);
  const results = read.filter(Boolean);

  // The same listing can't come from two shops, but two shops can share stock.
  const titles = new Set<string>();
  for (const r of results) r.items = r.items.filter((i) => !titles.has(titleKey(i.title)) && titles.add(titleKey(i.title)));
  // Trying out one shop abroad shouldn't come back empty.
  const share = ONLY ? 0 : S.minUsShare;
  let chosen = pickFinds(results, { target: S.target, maxPerShop: S.maxPerShop, minUsShare: share });

  const spend = noSpend();
  const captions = new Map<Picked, { note: string | null; category: string }>();
  const trouble: string[] = [];
  const client = USE_AI ? new Anthropic({ maxRetries: 6, timeout: 60_000 }) : null;
  const fallback = (p: Picked) => exactCategory(p.shop.category, tree);
  const label = async (p: Picked) => {
    let got: { note: string | null; category: string | null; why?: string } = { note: null, category: null };
    if (client && spend.usd < S.maxModelUsdPerRun) {
      try {
        got = await caption(client, tree, p, p.shop.category, spend);
      } catch (e) {
        // A bad key or an empty account fails every call the same way: stop, don't send a day of unlabelled finds.
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.BadRequestError) throw e;
        got.why = (e as Error).message.slice(0, 120);
      }
      if (got.why) trouble.push(`${p.title.slice(0, 60)}: ${got.why}`);
    }
    const category = got.category ?? fallback(p);
    if (category) captions.set(p, { note: got.note, category });
  };
  if (chosen.length) {
    // The first call alone writes the cached category list; the rest then read it.
    await label(chosen[0]);
    await inParallel(chosen.slice(1), 4, label);
  }
  chosen = enforceUsShare(chosen.filter((p) => captions.has(p)), share);
  const room = Math.max(0, S.maxFeaturedPerDay - filed.featuredToday);
  const featured = chooseFeatured(chosen, room);

  const items = chosen.map((p) => {
    const c = captions.get(p)!;
    const reason = featured.get(p);
    return {
      url: p.url,
      title: p.title,
      price: `${p.amount!.toFixed(2)} ${p.currency}`,
      shop: p.shop.name,
      ...(c.note ? { note: c.note } : {}),
      category: c.category,
      country: p.shop.country,
      imageUrl: p.imageUrl,
      ...(reason ? { featured: true, featuredReason: reason } : {}),
    };
  });

  const n = items.length;
  const us = items.filter((i) => i.country === "US").length;
  const pct = (x: number) => (n ? `${Math.round((100 * x) / n)}%` : "0%");
  const say = (s = "") => console.log(s);
  say("\nShops read");
  const waiting = results.filter((r) => r.outcome.startsWith("not tried"));
  for (const r of results) {
    if (waiting.includes(r)) continue;
    const left = Object.entries(r.left).map(([k, v]) => `${v} ${k}`).join(", ");
    say(`  ${r.shop.name}: ${r.outcome}; ${r.listed} listed, ${r.known} known${left ? `, left out ${left}` : ""} -> ${r.items.length} usable (${r.requests} requests)`);
  }
  if (waiting.length) say(`  Not tried, Shopify is refusing today (${waiting.length}): ${waiting.map((r) => r.shop.name).join(", ")}`);
  if (results.length < shops.length) say(`  Left for another day, enough found already: ${shops.length - results.length} shops`);
  say(`\nTotal ${n} finds (target ${S.target}) from ${new Set(items.map((i) => i.shop)).size} shops`);
  say(`US ${us} (${pct(us)}), abroad ${n - us} (${pct(n - us)})`);
  say(`Notes on ${items.filter((i) => "note" in i).length}; featured ${featured.size} (${filed.featuredToday} already featured today by other finds files, ${chooseFeatured(chosen, 999).size} of these would qualify)`);
  say("\nPer shop");
  for (const [k, v] of count(items, (i) => i.shop)) say(`  ${String(v).padStart(3)}  ${k}`);
  say("\nPer country");
  for (const [k, v] of count(items, (i) => i.country)) say(`  ${String(v).padStart(3)}  ${k}`);
  say("\nPer category");
  for (const [k, v] of count(items, (i) => i.category)) say(`  ${String(v).padStart(3)}  ${k}`);
  say(`\nModel cost: $${spend.usd.toFixed(4)} for ${spend.calls} ${CAPTION_MODEL} calls (${spend.input} input, ${spend.cacheWrite} cache write, ${spend.cacheRead} cache read, ${spend.output} output tokens)`);
  if (trouble.length) say(`Model answers not used in full (${trouble.length}):\n  ${trouble.slice(0, 10).join("\n  ")}`);

  if (n) {
    mkdirSync(OUT, { recursive: true });
    const time = started.toISOString().slice(11, 16).replace(":", "");
    const file = join(OUT, `finds-${today}-lean-${time}.json`);
    writeFileSync(`${file}.part`, JSON.stringify(items, null, 2) + "\n");
    renameSync(`${file}.part`, file);
    say(`\nWrote ${file}`);
  }
  if (SAVE) {
    state.read = { ...lastRead, ...Object.fromEntries(results.filter((r) => !waiting.includes(r)).map((r) => [r.shop.host, today])) };
    for (const r of results) for (const [k, why] of r.seenNow) state.seen[k] = [today, why];
    mkdirSync(WORK, { recursive: true });
    writeFileSync(`${STATE}.part`, JSON.stringify(state));
    renameSync(`${STATE}.part`, STATE);
  }
  if (!n) process.exitCode = 1;
  say(`Took ${Math.round((Date.now() - started.getTime()) / 1000)}s`);
}

main().catch((e) => {
  console.error(`lean finder failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
