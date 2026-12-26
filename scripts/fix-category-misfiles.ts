/**
 * Follow-up to the 2026-12-26 category pass: puts back finds the loose title
 * rules mis-filed (Chris asked for these fixes after the audit). It deletes,
 * merges and rolls up nothing. It adds one category (Mechanics' Chests &
 * Cabinets) and removes four stale CategoryRedirect rows whose old slug is now
 * a live category's slug (the redirect row goes, never a category).
 *
 * Each fix names the categories it reads, a title pattern, and where the find
 * goes: a category key, or ORIGIN = where the pass found it (the latest
 * FindMove into its current category), else `fallback`. Every move writes a
 * FindMove row and an undo file. Dry run unless --apply.
 *
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/fix-category-misfiles.ts [--apply]
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/fix-category-misfiles.ts --undo docs/category-pass/undo-fix-....json [--apply]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const ACTOR = "NotNew Staff";
const MECH = "TOOLS_CHESTS_MECHANICS_CHESTS_CABINETS";
const ORIGIN = "ORIGIN";
const SWORDS = "MILITARIA_JAPANESE_SWORDS";

type Fix = { id: string; from: string[]; re: RegExp; not?: RegExp; to: string; fallback?: string };
const FIXES: Fix[] = [
  { id: "samurai armour is not a sword", from: [SWORDS], re: /armou?r|yoroi|kabuto/i, to: "MILITARIA" },
  { id: "western swords out of Japanese Swords", from: [SWORDS], re: /sword|cane/i, not: /japan|katana|wakizashi|tanto|nihonto|nbthk|koshirae|shirasaya|mumei/i, to: "MILITARIA" },
  { id: "katana in Knives, Axes, Field Gear", from: ["KNIVES", "TOOLS_AXES_EDGE", "MILITARIA_WWII_FIELD_GEAR"], re: /katana|wakizashi|japanese (?:samurai )?sword\b/i, not: /tsuba|guard|fitting/i, to: SWORDS },
  { id: "tsuba in Knives, Axes, Field Gear", from: ["KNIVES", "TOOLS_AXES_EDGE", "MILITARIA_WWII_FIELD_GEAR"], re: /tsuba|sword guard/i, to: "MILITARIA_TSUBA_SWORD_FITTINGS" },
  { id: "battery toys into Battery-Operated", from: ["GAMES_TOYS", "TOYS_TIN_WINDUP", "TOYS_TIN_WINDUP_ROBOTS_SPACE_TOYS"], re: /battery[- ]operated/i, to: "TOYS_TIN_WINDUP_BATTERY_OPERATED" },
  { id: "Robot-brand cameras out of Robots & Space Toys", from: ["TOYS_TIN_WINDUP_ROBOTS_SPACE_TOYS"], re: /robot (?:star|super recorder)/i, to: "CAMERAS" },
  { id: "radios out of Robots & Space Toys", from: ["TOYS_TIN_WINDUP_ROBOTS_SPACE_TOYS"], re: /radios?\b/i, not: /radio shack/i, to: "ELECTRONICS_RADIOS" },
  { id: "Snap-on and Craftsman cabinets out of Machinist Chests", from: ["TOOLS_CHESTS_MACHINIST_CHESTS"], re: /snap-on|craftsman|mechanic|roll(?:ing|-away)?\b|flip-top|top chest|intermediate|wall cabinet|\bcart\b|\bmbc\b/i, not: /machinist|gerstner|patternmaker/i, to: MECH },
  { id: "signed books into Rare Books > Signed & Inscribed", from: ["BOOKS_PAPER_EPHEMERA_AUTOGRAPHS_SIGNED_PHOTOS"], re: /signed (?:first(?! day)|copy|presentation)|first edition|novel|\bbook\b|copy of|signed copy|autobiography|inscribed copy|presentation copy|in jacket/i, to: "RARE_BOOKS_SIGNED_INSCRIBED" },
  { id: "signed pot and ball out of Autographs", from: ["BOOKS_PAPER_EPHEMERA_AUTOGRAPHS_SIGNED_PHOTOS"], re: /\bpot\b|baseball/i, to: ORIGIN, fallback: "BOOKS_PAPER_EPHEMERA" },
  { id: "non-advertisements out of Advertisements & Cards", from: ["BOOKS_PAPER_EPHEMERA_ADVERTISEMENTS_CARDS"], re: /./, not: /advert|trade card|postcard|\bads?\b/i, to: ORIGIN, fallback: "BOOKS_PAPER_EPHEMERA" },
  { id: "book titles and stamps out of Letters & Documents", from: ["BOOKS_PAPER_EPHEMERA_LETTERS_DOCUMENTS"], re: /^letters (?:to|of|from)|^the letters|stamps|^manuscripts:/i, to: ORIGIN, fallback: "BOOKS_PAPER_EPHEMERA" },
  { id: "painting titled 'door' out of Doors", from: ["SALVAGE_DOORS_HARDWARE"], re: /olieverf|bloemstilleven/i, to: ORIGIN, fallback: "CURIOSITIES" },
  { id: "protein powder and book out of Hammers", from: ["TOOLS_WOODWORKING_HAMMERS"], re: /whey|servings|hardcover/i, to: ORIGIN, fallback: "TOOLS_WOODWORKING" },
  { id: "Fossil-brand bookends out of Fossils", from: ["NATURAL_HISTORY_FOSSILS_METEORITES"], re: /bookends?/i, to: ORIGIN, fallback: "NATURAL_HISTORY" },
  { id: "cigar and tank cutters out of Moulding Planes", from: ["TOOLS_WOODWORKING_MOULDING_PLANES_CUTTERS"], re: /cigar|washer|tank/i, to: ORIGIN, fallback: "TOOLS_WOODWORKING" },
  { id: "bronze goods out of Bronze sculpture", from: ["ART_SCULPTURE_BRONZE"], re: /\brings?\b|hibachi|\btray|vases?\b|umbrella stand/i, to: ORIGIN, fallback: "ART_SCULPTURE" },
  { id: "Yamaha and club badge out of Norton", from: ["MOTORCYCLES_NORTON"], re: /yamaha|midsomer/i, to: ORIGIN, fallback: "MOTORCYCLES" },
  { id: "Walkmans and VCR out of Cassette Decks", from: ["MUSIC_HIFI_CASSETTE_REEL_TO_REEL_DECKS"], re: /walkman|video cassette|video ?2000/i, to: ORIGIN, fallback: "MUSIC_HIFI" },
  { id: "wireless receiver out of Amplifiers & Receivers", from: ["MUSIC_HIFI_AMPLIFIERS_RECEIVERS"], re: /wireless|mikroport|sennheiser/i, to: ORIGIN, fallback: "MUSIC_HIFI" },
  { id: "book out of Abstract paintings", from: ["ART_PAINTINGS_ABSTRACT"], re: /dictionary/i, to: ORIGIN, fallback: "ART_PAINTINGS" },
  { id: "photos out of Portraits", from: ["ART_PAINTINGS_PORTRAITS"], re: /tintype|photograph|studio portrait/i, to: ORIGIN, fallback: "ART_PAINTINGS" },
  { id: "game statues out of Busts & Figures", from: ["ART_SCULPTURE_BUSTS_FIGURES"], re: /resident evil|lara croft|licker|stack figure/i, to: ORIGIN, fallback: "ART_SCULPTURE" },
  { id: "panel coat out of Jackets & Coats", from: ["CLOTHING_FASHION_JACKETS_COATS"], re: /panel coat/i, to: ORIGIN, fallback: "CLOTHING_FASHION" },
  { id: "soapstone, bread board, interior out of Wood Carvings", from: ["ART_SCULPTURE_WOOD_CARVINGS"], re: /soapstone|bread ?board|interior/i, to: ORIGIN, fallback: "ART_SCULPTURE" },
  { id: "non-train toys out of Marx and Märklin", from: ["TRAINS_MARX", "TRAINS_MARKLIN"], re: /dump truck|bus terminal|mail truck|churn|fretsaw/i, to: ORIGIN, fallback: "GAMES_TOYS" },
  { id: "train accessory lots into Accessories & Stations", from: ["GAMES_TOYS_DIECAST_MODEL_VEHICLES"], re: /(?:marx|lionel).*accessories/i, to: "TRAINS_ACCESSORIES" },
  { id: "not war or political out of War & Political", from: ["POSTERS_PROPAGANDA_POLITICAL"], re: /emprunt national|stocks am|usa sports|ussr sports|societe centrale|société centrale|christmas overseas|hungarian industrial|credit national|crédit national|prevent forest|international women/i, to: ORIGIN, fallback: "POSTERS" },
];

const STALE_REDIRECTS = ["hand-tools", "mirrors", "cast-iron-cookware", "rollei"];

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const say = (s = "") => console.log(s);
  const undoFile = args.includes("--undo") ? args[args.indexOf("--undo") + 1] : undefined;
  if (undoFile) return undo(prisma, undoFile, apply);

  const keys = new Set((await prisma.category.findMany({ select: { key: true } })).map((c) => c.key));
  const needMech = !keys.has(MECH);
  const known = (k: string) => keys.has(k) || (k === MECH && needMech);
  for (const f of FIXES) for (const k of [...f.from, f.to, f.fallback ?? ORIGIN]) if (k !== ORIGIN && !known(k)) throw new Error(`fix "${f.id}" uses missing category ${k}`);

  const finds = await prisma.find.findMany({ where: { category: { in: [...new Set(FIXES.flatMap((f) => f.from))] } }, select: { id: true, title: true, category: true, model: true } });
  const taken = new Set<string>();
  const moves: { id: string; from: string; to: string; fix: string; model: string | null; title: string }[] = [];
  const origin = new Map<string, string>();
  const mv = await prisma.findMove.findMany({ where: { findId: { in: finds.map((f) => f.id) } }, orderBy: { createdAt: "desc" }, select: { findId: true, fromKey: true, toKey: true } });
  const cur = new Map(finds.map((f) => [f.id, f.category]));
  for (const m of mv) if (!origin.has(m.findId) && m.toKey === cur.get(m.findId)) origin.set(m.findId, m.fromKey);
  for (const fx of FIXES) {
    for (const f of finds) {
      if (taken.has(f.id) || !fx.from.includes(f.category) || !fx.re.test(f.title) || (fx.not && fx.not.test(f.title))) continue;
      let to = fx.to === ORIGIN ? origin.get(f.id) ?? fx.fallback! : fx.to;
      if (!keys.has(to) && to !== MECH) to = fx.fallback ?? f.category;
      if (to === f.category) continue;
      taken.add(f.id);
      moves.push({ id: f.id, from: f.category, to, fix: fx.id, model: f.model, title: f.title });
    }
  }
  const redirects = await prisma.categoryRedirect.findMany({ where: { fromSlug: { in: STALE_REDIRECTS } } });
  const liveSlugs = new Set((await prisma.category.findMany({ where: { slug: { in: STALE_REDIRECTS } }, select: { slug: true } })).map((c) => c.slug));
  const delRedirects = redirects.filter((r) => liveSlugs.has(r.fromSlug));

  say(`${apply ? "" : "(dry) "}${moves.length} finds to move, ${needMech ? "1 category to create, " : ""}${delRedirects.length} stale redirect rows to delete`);
  for (const fx of FIXES) {
    const g = moves.filter((m) => m.fix === fx.id);
    say(`\n  ${String(g.length).padStart(3)}  ${fx.id}`);
    for (const m of g) say(`       ${m.from} > ${m.to}   ${m.title.slice(0, 80)}`);
  }
  if (!apply) return prisma.$disconnect();

  const batch = `category-fix-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const undoDoc = { batch, created: [] as string[], redirects: delRedirects, moves: moves.map((m) => ({ id: m.id, from: m.from, to: m.to, model: m.model })) };
  await prisma.$transaction(
    async (tx) => {
      if (needMech) {
        const sortOrder = ((await tx.category.aggregate({ where: { parentKey: "TOOLS_CHESTS" }, _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1;
        await tx.category.create({ data: { key: MECH, slug: "mechanics-chests-cabinets", label: "Mechanics' Chests & Cabinets", parentKey: "TOOLS_CHESTS", blurb: "", sortOrder, createdByName: ACTOR } });
        await tx.categoryLog.create({ data: { action: "CREATE", categoryKey: MECH, actorName: ACTOR, detail: { label: "Mechanics' Chests & Cabinets", parentKey: "TOOLS_CHESTS", batch } } });
        undoDoc.created.push(MECH);
      }
      const groups = new Map<string, typeof moves>();
      for (const m of moves) groups.set(`${m.from}>${m.to}>${m.fix}`, [...(groups.get(`${m.from}>${m.to}>${m.fix}`) ?? []), m]);
      for (const g of groups.values()) {
        const ids = g.map((m) => m.id);
        // model chips belong to the category the find leaves
        await tx.find.updateMany({ where: { id: { in: ids } }, data: { category: g[0].to, model: null } });
        await tx.findMove.createMany({ data: g.map((m) => ({ findId: m.id, fromKey: m.from, toKey: m.to, alsoIn: [], rule: `fix: ${m.fix}`, batch })) });
      }
      await tx.categoryRedirect.deleteMany({ where: { fromSlug: { in: delRedirects.map((r) => r.fromSlug) } } });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  mkdirSync("docs/category-pass", { recursive: true });
  const file = `docs/category-pass/undo-${batch}.json`;
  writeFileSync(file, JSON.stringify(undoDoc));
  say(`\ndone: ${moves.length} finds moved (batch ${batch})\nundo: ${file}`);
  await prisma.$disconnect();
}

async function undo(prisma: Awaited<typeof import("../src/lib/prisma")>["prisma"], file: string, apply: boolean) {
  const u = JSON.parse(readFileSync(file, "utf8")) as { batch: string; created: string[]; redirects: { fromSlug: string; fromKey: string; toKey: string; model: string | null; batch: string }[]; moves: { id: string; from: string; to: string; model: string | null }[] };
  const here = await prisma.find.findMany({ where: { id: { in: u.moves.map((m) => m.id) } }, select: { id: true, category: true } });
  const cur = new Map(here.map((f) => [f.id, f.category]));
  const back = u.moves.filter((m) => cur.get(m.id) === m.to);
  console.log(`${apply ? "" : "(dry) "}${back.length} of ${u.moves.length} finds go back; ${u.redirects.length} redirect rows restored; ${u.created.length} category removed if empty`);
  if (!apply) return prisma.$disconnect();
  await prisma.$transaction(async (tx) => {
    for (const m of back) await tx.find.update({ where: { id: m.id }, data: { category: m.from, model: m.model } });
    await tx.findMove.deleteMany({ where: { batch: u.batch } });
    for (const r of u.redirects) await tx.categoryRedirect.upsert({ where: { fromSlug: r.fromSlug }, create: { fromSlug: r.fromSlug, fromKey: r.fromKey, toKey: r.toKey, model: r.model, batch: r.batch }, update: {} });
    for (const key of u.created) {
      const [f, q, k] = await Promise.all([tx.find.count({ where: { category: key } }), tx.queueItem.count({ where: { category: key } }), tx.category.count({ where: { parentKey: key } })]);
      if (!f && !q && !k) {
        await tx.findCategory.deleteMany({ where: { categoryKey: key } });
        await tx.category.delete({ where: { key } });
      }
    }
    await tx.categoryLog.create({ data: { action: "UNDO", categoryKey: null, actorName: ACTOR, detail: { batch: u.batch, file } } });
  });
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
