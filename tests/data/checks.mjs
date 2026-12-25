// The nightly data-quality checks. Each reads the database (never writes) and
// returns offenders: { id, label, detail, href }. `id` must be stable, since
// baselines (tests/data/baselines/<check>.json) list the ids already known.
//   severity "red"   = fails the run when an offender is not in the baseline
//   severity "info"  = reported, never fails
import { moderate, imageKey } from "../../src/lib/sourcing/moderate.ts";
import { bareIndianInMotorcycles, DEFAULT_SWEEP_CAP, priceGlitch, STALE_DAYS, sweepProblem, toyInMotoring } from "./rules.ts";

const SITE = process.env.SITE_URL ?? "http://10.0.10.110:3000";
const findHref = (id) => `${SITE}/finds/${id}`;

// Slug chain from the root for every category, one query.
const PATHS_SQL = `
  WITH RECURSIVE t AS (
    SELECT key, slug, label, "parentKey", ARRAY[slug] AS path, 1 AS depth, ARRAY[key] AS seen
    FROM "Category" WHERE "parentKey" IS NULL
    UNION ALL
    SELECT c.key, c.slug, c.label, c."parentKey", t.path || c.slug, t.depth + 1, t.seen || c.key
    FROM "Category" c JOIN t ON c."parentKey" = t.key WHERE NOT c.key = ANY(t.seen)
  ) SELECT * FROM t`;

const isHttp = (u) => typeof u === "string" && /^https?:\/\/\S+$/i.test(u);

export const CHECKS = [
  {
    id: "image-missing",
    severity: "red",
    title: "Published finds with no usable photo",
    async run(db) {
      const { rows } = await db.query(
        `SELECT id, title, "hasPhoto", images, "sourceImages" FROM "Find" WHERE status = 'APPROVED' AND availability = 'AVAILABLE'`,
      );
      return rows
        .filter((f) => !f.hasPhoto || ![...(f.images ?? []), ...(f.sourceImages ?? [])].some(isHttp) || (f.images ?? []).some((u) => !isHttp(u)))
        .map((f) => ({
          id: f.id,
          label: f.title,
          detail: !f.hasPhoto ? "hasPhoto is false" : "no http(s) image URL, or an image entry that is blank or a data URI",
          href: findHref(f.id),
        }));
    },
  },
  {
    id: "image-shared",
    severity: "red",
    title: "One photo shared by 3 or more published finds (likely a shop logo or placeholder)",
    async run(db) {
      const { rows } = await db.query(
        `SELECT id, title, COALESCE(images[1], "sourceImages"[1]) AS img FROM "Find"
         WHERE status = 'APPROVED' AND COALESCE(images[1], "sourceImages"[1]) IS NOT NULL`,
      );
      const groups = new Map();
      for (const f of rows) {
        const k = imageKey(f.img);
        if (k) groups.set(k, [...(groups.get(k) ?? []), f]);
      }
      return [...groups.entries()]
        .filter(([, g]) => g.length >= 3)
        .flatMap(([k, g]) => g.map((f) => ({ id: f.id, label: f.title, detail: `${g.length} finds share ${k}`, href: findHref(f.id) })));
    },
  },
  {
    id: "category-structure",
    severity: "red",
    title: "Orphan or cyclic categories, published finds in Curiosities, duplicate cross-listings",
    async run(db) {
      const out = [];
      const all = await db.query(`SELECT key, slug, label, "parentKey" FROM "Category"`);
      const reach = new Set((await db.query(PATHS_SQL)).rows.map((r) => r.key));
      for (const c of all.rows)
        if (!reach.has(c.key)) out.push({ id: `cat:${c.key}`, label: c.label, detail: "not reachable from a top-level category (orphan or cycle)", href: `${SITE}/categories/${c.slug}` });
      const cur = await db.query(`SELECT id, title FROM "Find" WHERE status = 'APPROVED' AND category = 'CURIOSITIES'`);
      for (const f of cur.rows) out.push({ id: `cur:${f.id}`, label: f.title, detail: "published under Curiosities", href: findHref(f.id) });
      const dup = await db.query(
        `SELECT f.id, f.title FROM "FindCategory" fc JOIN "Find" f ON f.id = fc."findId" AND f.category = fc."categoryKey"`,
      );
      for (const f of dup.rows) out.push({ id: `dupx:${f.id}`, label: f.title, detail: "also-listed in its own primary category", href: findHref(f.id) });
      return out;
    },
  },
  {
    id: "category-depth",
    severity: "info", // Chris 2026-12-25: wait for the category-audit decision, then make this red
    title: "Categories deeper than 3 levels (target: 3 levels plus filters)",
    async run(db) {
      const { rows } = await db.query(`${PATHS_SQL.replace("SELECT * FROM t", "SELECT key, label, depth, path FROM t WHERE depth > 3")}`);
      return rows.map((c) => ({ id: `depth:${c.key}`, label: c.label, detail: `level ${c.depth}: ${c.path.join(" > ")}`, href: `${SITE}/categories/${c.path.join("/")}` }));
    },
  },
  {
    id: "routing-rules",
    severity: "red",
    title: "Routing decisions: toys not in Motoring, bare \"Indian\" not in Motorcycles",
    async run(db) {
      const paths = new Map((await db.query(PATHS_SQL)).rows.map((r) => [r.key, r.path]));
      const { rows } = await db.query(`SELECT id, title, category FROM "Find" WHERE status = 'APPROVED'`);
      const out = [];
      for (const f of rows) {
        const path = paths.get(f.category) ?? [];
        if (toyInMotoring(f.title, path)) out.push({ id: `toy:${f.id}`, label: f.title, detail: `toy filed under ${path.join(" > ")}`, href: findHref(f.id) });
        if (bareIndianInMotorcycles(f.title, path)) out.push({ id: `indian:${f.id}`, label: f.title, detail: `"Indian" without motorcycle context in ${path.join(" > ")}`, href: findHref(f.id) });
      }
      return out;
    },
  },
  {
    id: "moderation-live",
    severity: "red",
    title: "Published finds that a block rule in config/moderation-rules.json would refuse today",
    async run(db) {
      const { rows } = await db.query(
        `SELECT id, title, url, "sourceName", "sellerText", category, COALESCE(images[1], "sourceImages"[1]) AS img FROM "Find" WHERE status = 'APPROVED'`,
      );
      const out = [];
      for (const f of rows) {
        const v = moderate({ title: f.title, url: f.url, shop: f.sourceName, sellerText: f.sellerText, category: f.category, imageUrl: f.img });
        if (v?.action === "block") out.push({ id: f.id, label: f.title, detail: v.reason, href: findHref(f.id) });
      }
      return out;
    },
  },
  {
    id: "price-glitch",
    severity: "red",
    title: "Price glitches on published finds (zero, over $250k, round dummy prices, missing dollar price)",
    async run(db) {
      const { rows } = await db.query(
        `SELECT id, title, price, "priceAmount", "priceWas" FROM "Find" WHERE status = 'APPROVED' AND availability = 'AVAILABLE'`,
      );
      return rows.flatMap((f) => {
        const why = priceGlitch(f);
        return why ? [{ id: f.id, label: f.title, detail: why, href: findHref(f.id) }] : [];
      });
    },
  },
  {
    id: "stale-listings",
    severity: "red",
    title: `Live finds whose listing hasn't been re-checked in ${STALE_DAYS}+ days (or never), by source`,
    async run(db) {
      // Facebook finds can't be checked (needs a login), so they are not counted here.
      const { rows } = await db.query(
        `SELECT "sourceSite" AS src,
                count(*) FILTER (WHERE "sourceCheckedAt" IS NULL) AS never,
                count(*) FILTER (WHERE "sourceCheckedAt" < now() - make_interval(days => $1)) AS old,
                count(*) AS live
         FROM "Find" WHERE status = 'APPROVED' AND availability = 'AVAILABLE' AND "sourceSite" <> 'FACEBOOK'
         GROUP BY 1`,
        [STALE_DAYS],
      );
      return rows
        .filter((r) => Number(r.never) + Number(r.old) > 0)
        .map((r) => ({
          id: `stale:${r.src}`,
          label: r.src,
          detail: `${r.never} never checked, ${r.old} not checked in ${STALE_DAYS}+ days, of ${r.live} live`,
          href: `${SITE}/admin/sources`,
        }));
    },
  },
  {
    id: "sweep-health",
    severity: "red",
    title: "The daily listing sweep has stopped, or its backlog can't clear at the daily cap",
    async run(db) {
      const cap = Number(process.env.LISTING_SWEEP_MAX ?? DEFAULT_SWEEP_CAP);
      const { rows } = await db.query(
        `SELECT max("sourceCheckedAt") AS last,
                count(*) FILTER (WHERE "sourceCheckedAt" IS NULL OR "sourceCheckedAt" < now() - interval '20 hours') AS due
         FROM "Find" WHERE status IN ('APPROVED','PENDING') AND availability = 'AVAILABLE' AND "sourceSite" <> 'FACEBOOK'`,
      );
      const why = sweepProblem({ due: Number(rows[0].due), cap, lastCheckedAt: rows[0].last });
      return why ? [{ id: "sweep", label: "Listing sweep", detail: why, href: `${SITE}/admin/sources` }] : [];
    },
  },
  {
    id: "source-blocked",
    severity: "red",
    title: "A source has blocked the server for more than a day, so its finds can't be verified",
    async run(db) {
      const { rows } = await db.query(
        `SELECT source, since, note FROM "SourceHealth" WHERE blocked AND since < now() - interval '1 day'`,
      );
      return rows.map((r) => ({
        id: `blocked:${r.source}`,
        label: r.source,
        detail: `blocked since ${new Date(r.since).toISOString().slice(0, 10)}${r.note ? `: ${r.note}` : ""}`,
        href: `${SITE}/admin/sources`,
      }));
    },
  },
];
