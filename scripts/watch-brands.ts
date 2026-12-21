/**
 * Wristwatches by maker, from config/watch-brands.json (2026-12-20):
 *  - makes the maker categories the list has items for (Jaeger-LeCoultre, A. Lange & Söhne, Piaget...),
 *    each with a Theme row so the importer files new ones there;
 *  - re-slugs the two Genève categories (universal-gen-ve -> universal-geneve, omega-gen-ve -> omega-geneve),
 *    old slugs kept as CategoryRedirect rows;
 *  - moves watches out of Wristwatches (and Rolex/Omega/Seiko) into the maker or model they name, the way
 *    the importer now routes them (routeToThemed with the brand spellings). Watch ads and signs stay put:
 *    they aren't watches, and the Automobilia split decides where ads live;
 *  - marks the matching /admin suggestions as created.
 *
 * Dry run by default (writes docs/watch-brands/). --apply: one transaction, finds logged as FindMove batch
 * watch-brands-2026-12-20, queue items in the CategoryLog entry. --undo: puts it back (docs/watch-brands/UNDO.md).
 *
 * Usage (app folder): node ../deploy/with-env.mjs . npx tsx scripts/watch-brands.ts [--apply | --undo]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { routeToThemed, type ThemedCategory } from "../src/lib/children";
import { WATCH_BRANDS, BRAND_KEYWORDS, CHILD_KEYWORDS } from "../src/lib/watch-brands";

const BATCH = "watch-brands-2026-12-20";
const REPORT = "docs/watch-brands";
const RESLUG: Record<string, [string, string]> = {
  WATCHES_UNIVERSAL_GEN_VE: ["universal-gen-ve", "universal-geneve"],
  WATCHES_OMEGA_OMEGA_GEN_VE: ["omega-gen-ve", "omega-geneve"],
};
// Not watches: magazine ads, dealer signs, catalogues, and the odd charm.
const NOT_A_WATCH = /\b(advertisement|advert|ad|ads|pamphlet|brochure|page|magazine|catalog|catalogue|sign|poster|print|charm|wall clock)\b|掛け時計|置時計|掛け置き/i;
// Pocket watches the maker spotted go to Pocket Watches, not a wristwatch maker.
const POCKET = /\bpocket ?watch|\bhunter\b|懐中時計/i;
// One-off moves by id, checked against the title so a reused id can't send the wrong thing.
const BY_HAND: { id: string; title: RegExp; to: string; why: string }[] = [];
const MOTORSPORT = "AUTOMOTIVE_MOTORSPORT";

type Item = { kind: "find" | "queue"; id: string; title: string; category: string };

async function main() {
  const apply = process.argv.includes("--apply");
  const undo = process.argv.includes("--undo");
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  if (undo) return undoIt(prisma);

  const cats = await prisma.category.findMany({ select: { key: true, slug: true, label: true, theme: true, parentKey: true } });
  const byKey = new Map(cats.map((c) => [c.key, c]));
  if (!byKey.has("WATCHES")) throw new Error("no Wristwatches category");
  if (await prisma.findMove.count({ where: { batch: BATCH } })) throw new Error(`${BATCH} already applied; --undo first`);

  // Brands to make: listed, not already a category, and allowed.
  const planned = WATCH_BRANDS.filter((b) => b.create !== false && !byKey.has(b.key));
  const themeRows = await prisma.theme.findMany({ select: { theme: true, position: true } });
  const haveTheme = new Set(themeRows.map((t) => t.theme));
  const newThemes = planned
    .filter((b) => !haveTheme.has(b.theme))
    .map((b) => ({ theme: b.theme, keywords: BRAND_KEYWORDS.get(b.theme)?.length ? BRAND_KEYWORDS.get(b.theme)! : (CHILD_KEYWORDS.get(b.theme) ?? []) }));

  const rules = [...(await loadThemes(prisma, { fresh: true })), ...newThemes];
  const themed: ThemedCategory[] = [
    ...cats.filter((c) => c.theme).map((c) => ({ key: c.key, theme: c.theme, parentKey: c.parentKey })),
    ...planned.map((b) => ({ key: b.key, theme: b.theme, parentKey: "WATCHES" })),
  ];
  const from = ["WATCHES", ...new Set(themed.filter((c) => c.parentKey?.startsWith("WATCHES")).map((c) => c.parentKey!))];

  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: { in: from }, status: { not: "REJECTED" } }, select: { id: true, title: true, category: true } }),
    prisma.queueItem.findMany({ where: { category: { in: from }, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true, category: true } }),
  ]);
  const items: Item[] = [...finds.map((f) => ({ kind: "find" as const, ...f })), ...queue.map((q) => ({ kind: "queue" as const, ...q }))];

  const moves: (Item & { to: string; why: string })[] = [];
  const keptAds: Item[] = [];
  for (const it of items) {
    const to = routeToThemed(it.category, { title: it.title }, themed, rules);
    if (to === it.category) continue;
    if (NOT_A_WATCH.test(it.title)) {
      keptAds.push(it);
      continue;
    }
    if (POCKET.test(it.title) && byKey.has("WATCHES_POCKET")) {
      if (it.category === "WATCHES") moves.push({ ...it, to: "WATCHES_POCKET", why: "pocket watch" });
      continue;
    }
    moves.push({ ...it, to, why: byKey.get(it.category)?.parentKey === "WATCHES" ? "model named in title" : "maker named in title" });
  }
  // The Rolex 24 at Daytona car ad filed as a Rolex watch goes with the other racing ads.
  const rolex24 = await prisma.find.findMany({ where: { category: { startsWith: "WATCHES_ROLEX" }, status: { not: "REJECTED" }, title: { contains: "Rolex 24", mode: "insensitive" } }, select: { id: true, title: true, category: true } });
  for (const f of rolex24) if (byKey.has(MOTORSPORT)) moves.push({ kind: "find", ...f, to: MOTORSPORT, why: "car-race ad, not a watch" });
  for (const h of BY_HAND) {
    const it = items.find((x) => x.id === h.id && h.title.test(x.title));
    if (it) moves.push({ ...it, to: h.to, why: h.why });
  }

  const landing = new Set(moves.map((m) => m.to));
  const create = planned.filter((b) => landing.has(b.key));
  const skippedEmpty = planned.filter((b) => !landing.has(b.key)).map((b) => b.label);
  const label = (k: string) => byKey.get(k)?.label ?? WATCH_BRANDS.find((b) => b.key === k)?.label ?? k;
  const tally: Record<string, { finds: number; queue: number }> = {};
  for (const m of moves) (tally[label(m.to)] ??= { finds: 0, queue: 0 })[m.kind === "find" ? "finds" : "queue"]++;
  const leftInBucket = items.filter((it) => it.category === "WATCHES" && !moves.some((m) => m.id === it.id));

  const reslug = Object.entries(RESLUG).filter(([k, [old]]) => byKey.get(k)?.slug === old);
  const suggestions = await prisma.categorySuggestion.findMany({ where: { parentKey: "WATCHES", status: "OPEN" } });
  const brandBySuggestion = (theme: string) => {
    const name = theme.slice(theme.indexOf("/") + 1);
    return WATCH_BRANDS.find((b) => b.theme === name || [...(BRAND_KEYWORDS.get(b.theme) ?? []), ...(CHILD_KEYWORDS.get(b.theme) ?? [])].some((k) => k === name || k.startsWith(`${name} `)));
  };
  const doneSuggestions = suggestions
    .map((s) => ({ s, b: brandBySuggestion(s.theme) }))
    .filter((x): x is { s: (typeof suggestions)[number]; b: (typeof WATCH_BRANDS)[number] } => !!x.b && (create.includes(x.b) || byKey.has(x.b.key)));

  mkdirSync(REPORT, { recursive: true });
  const tsv = (rows: string[][]) => rows.map((r) => r.map((c) => c.replace(/[\t\n]/g, " ")).join("\t")).join("\n") + "\n";
  writeFileSync(`${REPORT}/moves.tsv`, tsv([["kind", "id", "from", "to", "why", "title"], ...moves.map((m) => [m.kind, m.id, m.category, m.to, m.why, m.title])]));
  writeFileSync(`${REPORT}/ads-left-in-place.tsv`, tsv([["kind", "id", "category", "title"], ...keptAds.map((m) => [m.kind, m.id, m.category, m.title])]));
  writeFileSync(`${REPORT}/still-unsorted.tsv`, tsv([["kind", "id", "title"], ...leftInBucket.map((m) => [m.kind, m.id, m.title])]));
  const summary = {
    batch: BATCH,
    create: create.map((b) => `${b.label} (${b.key}, /${b.slug})`),
    notCreatedNoItems: skippedEmpty,
    newThemes: newThemes.filter((t) => create.some((b) => b.theme === t.theme)).map((t) => t.theme),
    reslug: reslug.map(([k, [a, b]]) => `${k}: ${a} -> ${b}`),
    moved: tally,
    totalMoved: moves.length,
    adsLeftInPlace: keptAds.length,
    stillInWristwatches: { finds: leftInBucket.filter((x) => x.kind === "find").length, queue: leftInBucket.filter((x) => x.kind === "queue").length },
    suggestionsMarkedCreated: doneSuggestions.map((x) => `${x.s.theme} -> ${x.b.key}`),
  };
  writeFileSync(`${REPORT}/summary.json`, JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  if (!apply) {
    console.log("dry run: nothing written (--apply to write)");
    return prisma.$disconnect();
  }

  await prisma.$transaction(async (tx) => {
    let pos = themeRows.reduce((m, t) => Math.max(m, t.position), -1);
    for (const t of newThemes) if (create.some((b) => b.theme === t.theme)) await tx.theme.create({ data: { theme: t.theme, keywords: t.keywords, source: "staff", position: ++pos } });
    for (const b of create)
      await tx.category.create({ data: { key: b.key, slug: b.slug!, label: b.label, theme: b.theme, parentKey: "WATCHES", createdByName: "watch-brands.ts" } });
    for (const [key, [old, slug]] of reslug) {
      await tx.category.update({ where: { key }, data: { slug } });
      await tx.categoryRedirect.upsert({ where: { fromSlug: old }, create: { fromSlug: old, fromKey: key, toKey: key, batch: BATCH }, update: { toKey: key, batch: BATCH } });
    }
    for (const m of moves) {
      if (m.kind === "find") {
        const n = await tx.find.updateMany({ where: { id: m.id, category: m.category }, data: { category: m.to } });
        if (n.count) await tx.findMove.create({ data: { findId: m.id, fromKey: m.category, toKey: m.to, rule: m.why, batch: BATCH } });
      } else await tx.queueItem.updateMany({ where: { id: m.id, category: m.category }, data: { category: m.to } });
    }
    for (const { s, b } of doneSuggestions)
      await tx.categorySuggestion.update({ where: { id: s.id }, data: { status: "CREATED", categoryKey: b.key, label: b.label, decidedAt: new Date(), decidedByName: "watch-brands.ts" } });
    await tx.categoryLog.create({
      data: {
        action: "APPLY_TREE",
        categoryKey: "WATCHES",
        actorName: "watch-brands.ts",
        detail: { ...summary, queueMoves: moves.filter((m) => m.kind === "queue").map((m) => [m.id, m.category, m.to]), suggestionIds: doneSuggestions.map((x) => x.s.id) },
      },
    });
  }, { timeout: 120_000 });
  const { assignModels } = await import("../src/lib/models-db");
  console.log(`applied; models: ${await assignModels(prisma)} items changed`);
  await prisma.$disconnect();
}

async function undoIt(prisma: (typeof import("../src/lib/prisma"))["prisma"]) {
  const log = await prisma.categoryLog.findFirst({ where: { action: "APPLY_TREE", actorName: "watch-brands.ts", detail: { path: ["batch"], equals: BATCH } }, orderBy: { createdAt: "desc" } });
  if (!log) throw new Error(`${BATCH} isn't applied here`);
  const d = log.detail as { create: string[]; queueMoves: [string, string, string][]; suggestionIds: string[]; reslug: string[] };
  const made = d.create.map((c) => c.match(/\((\w+),/)![1]);
  await prisma.$transaction(async (tx) => {
    const fm = await tx.findMove.findMany({ where: { batch: BATCH } });
    for (const m of fm) await tx.find.updateMany({ where: { id: m.findId, category: m.toKey }, data: { category: m.fromKey } });
    for (const [id, fromKey, toKey] of d.queueMoves) await tx.queueItem.updateMany({ where: { id, category: toKey }, data: { category: fromKey } });
    // Anything that reached a new maker since goes back to Wristwatches.
    await tx.find.updateMany({ where: { category: { in: made } }, data: { category: "WATCHES" } });
    await tx.queueItem.updateMany({ where: { category: { in: made } }, data: { category: "WATCHES" } });
    await tx.savedSearch.updateMany({ where: { category: { in: made } }, data: { category: "WATCHES" } });
    await tx.categorySuggestion.updateMany({ where: { id: { in: d.suggestionIds } }, data: { status: "OPEN", categoryKey: null, decidedAt: null, decidedByName: null } });
    await tx.categoryModel.deleteMany({ where: { categoryKey: { in: made } } });
    const themes = (await tx.category.findMany({ where: { key: { in: made } }, select: { theme: true } })).map((c) => c.theme!).filter(Boolean);
    await tx.category.deleteMany({ where: { key: { in: made } } });
    await tx.theme.deleteMany({ where: { theme: { in: themes }, source: "staff" } });
    for (const [key, [old]] of Object.entries(RESLUG)) {
      await tx.categoryRedirect.deleteMany({ where: { fromSlug: old, batch: BATCH } });
      await tx.category.updateMany({ where: { key }, data: { slug: old } });
    }
    await tx.findMove.deleteMany({ where: { batch: BATCH } });
    await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: "WATCHES", actorName: "watch-brands.ts", detail: { undo: BATCH } } });
  }, { timeout: 120_000 });
  console.log("undone");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
