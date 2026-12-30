/**
 * Category nodes, 2026-12-30 (tree and reasoning: docs/category-nodes/README.md).
 * Creates the NEW nodes, renames Fossils & Meteorites to Fossils, and refiles open finds and queue items by title:
 * RULES change the category, ALSO only adds a second category.
 * Dry run by default (writes docs/category-nodes/dry-run.txt). --apply and --undo dump the database to ../backups/ first.
 *
 * Usage (app folder): node ../deploy/with-env.mjs . npx tsx scripts/category-nodes.ts [--apply | --undo]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Prisma } from "@prisma/client";

const BATCH = "category-nodes-2026-12-30";
const ACTOR = "category-nodes.ts";
const PG_DUMP = process.env.PG_DUMP ?? "/opt/homebrew/opt/postgresql@18/bin/pg_dump";

const MUSIC = "RECORDS_MEMORABILIA";
const AWARDS = `${MUSIC}_AWARDS`;
const MERCH = `${MUSIC}_CLOTHING_TOUR_MERCH`;
const SIGNED = `${MUSIC}_SIGNED`;
const USED = `${MUSIC}_STAGE_TOUR_USED`;
const TOYS = "GAMES_TOYS";
const KENNER = `${TOYS}_KENNER`;
const STAR_WARS = `${KENNER}_STAR_WARS`;
const NATURE = "NATURAL_HISTORY";
const FOSSILS = `${NATURE}_FOSSILS_METEORITES`; // keys never change; the label becomes Fossils
const MINERALS = `${NATURE}_MINERALS`;
const CYCLING = "SPORTS_CYCLING";
const BICYCLES = `${CYCLING}_VINTAGE_BICYCLES`;
const JERSEYS = `${CYCLING}_JERSEYS_CAPS`;
const LITERATURE = `${CYCLING}_LITERATURE_POSTERS`;
const AUTOGRAPHS = "BOOKS_PAPER_EPHEMERA_AUTOGRAPHS_SIGNED_PHOTOS";

// Parents before children: created in this order, deleted in reverse.
const NEW = [
  { key: AWARDS, parentKey: MUSIC, slug: "gold-platinum-awards", label: "Gold & Platinum Awards", sortOrder: 1, blurb: "Gold, silver and platinum record awards from the RIAA, BPI and other music trade bodies." },
  { key: MERCH, parentKey: MUSIC, slug: "clothing-tour-merch", label: "Clothing & Tour Merch", sortOrder: 2, blurb: "Vintage band T-shirts, crew shirts and merchandise sold on tour." },
  { key: SIGNED, parentKey: MUSIC, slug: "signed-music-memorabilia", label: "Signed", sortOrder: 3, blurb: "Records, instruments, photographs and programs signed by the musicians." },
  { key: USED, parentKey: MUSIC, slug: "stage-tour-used", label: "Stage & Tour Used", sortOrder: 4, blurb: "Instruments, picks, drumsticks and clothing used on stage or on tour." },
  { key: KENNER, parentKey: TOYS, slug: "kenner", label: "Kenner", sortOrder: 0, childAxis: "series", blurb: "Kenner toys and figures, from Star Wars to Super Powers and The Six Million Dollar Man." },
  { key: STAR_WARS, parentKey: KENNER, slug: "star-wars", label: "Star Wars", sortOrder: 1, blurb: "Vintage Kenner Star Wars figures, vehicles and playsets, 1977 to 1985." },
  { key: MINERALS, parentKey: NATURE, slug: "minerals", label: "Minerals", sortOrder: 2, blurb: "Mineral specimens, crystals, geodes and meteorites." },
  { key: JERSEYS, parentKey: CYCLING, slug: "jerseys-caps", label: "Jerseys & Caps", sortOrder: 2, blurb: "Vintage team and club cycling jerseys, caps and race clothing." },
  { key: LITERATURE, parentKey: CYCLING, slug: "cycling-literature-posters", label: "Literature & Posters", sortOrder: 3, blurb: "Bicycle catalogs, brochures, race maps, prints and cycling posters." },
];
const RENAME = { slug: "fossils", label: "Fossils", blurb: "Fossil fish, ammonites, trilobites, dinosaur bones, megalodon teeth and mammoth tusks." };

type Rule = { from: string[]; to: string; re: RegExp; not?: RegExp };
const BIKE_PARTS = /badge|emblem|license plate|\bsign\b|luggage rack|\blights\b|\bpump\b|trade card|(bicycle|bike) tank\b/i;

/** First match wins. */
const RULES: Rule[] = [
  { from: [MUSIC, "CURIOSITIES"], to: AWARDS, re: /\b(riaa|bpi)\b|\b(gold|platinum|silver) (disc|record|album|lp)\b.*award|platinum award/i },
  { from: [MUSIC], to: USED, re: /stage[- ](used|worn|played)|\bworn\b|guitar pick/i },
  { from: [AUTOGRAPHS], to: USED, re: /used drumsticks/i },
  { from: [MUSIC], to: SIGNED, re: /\b(signed|autographed|signature)\b/i },
  { from: [AUTOGRAPHS], to: SIGNED, re: /\balbum signed\b/i },
  { from: ["MUSIC_RECORDS"], to: SIGNED, re: /\bsigned\b/i },
  { from: [MUSIC], to: MERCH, re: /t-shirt|knickers/i },
  { from: ["CLOTHING_FASHION"], to: MERCH, re: /\b(concert|tour|iron maiden|siouxsie|warren g)\b.*t-shirt/i },

  { from: [TOYS, `${TOYS}_ACTION_FIGURES`, "CURIOSITIES"], to: STAR_WARS, not: /toy guide/i,
    re: /kenner.*(star wars|empire strikes|return of the jedi|rotj|c-3po|leia|boba fett|darth vader|yoda|ewok|hammerhead|lando|power droid)|(ewok|lando|hoth|at-st).*kenner|^AT-AT - Complete in Canadian ESB Box/i },
  { from: [TOYS, `${TOYS}_ACTION_FIGURES`, "CURIOSITIES"], to: KENNER, re: /\bkenner\b/i, not: /toy guide/i },

  { from: [NATURE, FOSSILS, "SCIENTIFIC_INSTRUMENTS"], to: MINERALS, re: /meteorite|chondrite|pallasite/i },
  { from: [NATURE, `${NATURE}_TAXIDERMY`], to: FOSSILS, not: /bookends/i,
    re: /fossil|petrified|ammolite|saur|triceratops|dinosaur|solnhofen|woolly/i },
  { from: ["PETROLIANA"], to: FOSSILS, re: /shell fossil/i },
  { from: [NATURE], to: MINERALS,
    re: /mineral specimen|crystal specimen|aquamarine|tourmaline|garnets|fluorite|\bagate\b|amethyst|sapphire in|azurite|smithsonite|datolite|native copper|quartz/i },

  { from: [CYCLING, BICYCLES], to: JERSEYS, re: /jersey|skinsuit|cycling cap/i, not: /matth[äa]us|maldini/i }, // two football shirts
  { from: ["SPORTS"], to: JERSEYS, re: /gelati olmo team/i },
  { from: [CYCLING], to: LITERATURE, re: /brochure|catalog|poster|rospa|race meeting/i },
  { from: ["BOOKS_PAPER_EPHEMERA"], to: LITERATURE, re: /bicycle catalog/i },
  { from: ["POSTERS_ROCK"], to: LITERATURE, re: /tour de france/i, not: /porsche/i },
  { from: [CYCLING], to: BICYCLES, re: /\b(bike|bicycle|cruiser|randonneur)\b/i, not: BIKE_PARTS },
  { from: ["CURIOSITIES"], to: BICYCLES, re: /\b(schwinn|bicycle|time trial bike)\b/i, not: BIKE_PARTS },
];

const POSTERS = ["POSTERS", "POSTERS_ADVERTISING", "POSTERS_ADVERTISING_AUTOMOTIVE", "POSTERS_SPORTS", "ART_PRINTS"];
/** The object's own category stays (a poster is a poster, docs/categories.md); it is listed here too. Finds only. */
const ALSO: Rule[] = [
  { from: POSTERS, to: LITERATURE, re: /\b(bicycles?|cycling|cycles?|velo)\b/i, not: /head badge/i },
  { from: ["MAPS_GLOBES"], to: LITERATURE, re: /tour de france/i },
  { from: [AUTOGRAPHS], to: SIGNED, re: /beatles|rolling stones|\babba\b|george harrison|bob marley|annie lennox/i },
];

const match = (rules: Rule[], x: { category: string; title: string }) =>
  rules.find((r) => r.from.includes(x.category) && r.re.test(x.title) && !r.not?.test(x.title))?.to;

function backup(): string {
  const file = `../backups/notnew-pre-${BATCH}-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}.dump`;
  mkdirSync("../backups", { recursive: true });
  execFileSync(PG_DUMP, ["-Fc", "--no-owner", "--no-acl", "-d", process.env.DATABASE_URL!.split("?")[0], "-f", file], { stdio: "inherit" });
  console.log(`backup: ${file}`);
  return file;
}

type Client = (typeof import("../src/lib/prisma"))["prisma"];
type Detail = {
  batch: string;
  backup: string;
  created: string[];
  renamed: { slug: string; label: string; blurb: string };
  queueMoves: [id: string, from: string, to: string][];
  also: [findId: string, categoryKey: string][];
};

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  try {
    if (process.argv.includes("--undo")) await undo(prisma);
    else await run(prisma, process.argv.includes("--apply"));
  } finally {
    await prisma.$disconnect();
  }
}

async function run(prisma: Client, apply: boolean) {
  const slugs = [...NEW.map((n) => n.slug), RENAME.slug];
  const taken = await prisma.category.findMany({ where: { OR: [{ key: { in: NEW.map((n) => n.key) } }, { slug: { in: slugs } }] }, select: { key: true } });
  if (taken.length) throw new Error(`already there: ${taken.map((t) => t.key).join(", ")}`);
  const cats = new Map((await prisma.category.findMany()).map((c) => [c.key, c]));
  const known = new Set([...cats.keys(), ...NEW.map((n) => n.key)]);
  const missing = [...RULES, ...ALSO].flatMap((r) => [...r.from, r.to]).filter((k) => !known.has(k));
  if (missing.length) throw new Error(`no such category: ${missing.join(", ")}`);

  const from = [...new Set([...RULES, ...ALSO].flatMap((r) => r.from))];
  const select = { id: true, title: true, category: true } as const;
  const finds = await prisma.find.findMany({ where: { category: { in: from }, status: { not: "REJECTED" } }, select });
  const queue = await prisma.queueItem.findMany({ where: { category: { in: from }, status: { in: ["QUEUED", "POOL"] } }, select });
  const plan = (kind: "find" | "queue" | "also", rules: Rule[], items: typeof finds) =>
    items.flatMap((x) => {
      const to = match(rules, x);
      return to ? [{ ...x, kind, to }] : [];
    });
  const moves = [...plan("find", RULES, finds), ...plan("queue", RULES, queue)];
  const also = plan("also", ALSO, finds);

  const label = (k: string): string => {
    const c = NEW.find((n) => n.key === k) ?? cats.get(k)!;
    return `${c.parentKey ? `${label(c.parentKey)} > ` : ""}${k === FOSSILS ? RENAME.label : c.label}`;
  };
  const all = [...moves, ...also];
  const count = (k: string, kind: string) => all.filter((m) => m.to === k && m.kind === kind).length;
  const report = [
    `${apply ? "APPLIED" : "DRY RUN"} batch ${BATCH}`,
    "",
    "| Node | Finds moved in | Queued moved in | Finds also listed |",
    "|---|---:|---:|---:|",
    ...[...NEW.map((n) => n.key), FOSSILS, BICYCLES].map((k) => `| ${label(k)} | ${count(k, "find")} | ${count(k, "queue")} | ${count(k, "also")} |`),
    `| Total | ${moves.filter((m) => m.kind === "find").length} | ${moves.filter((m) => m.kind === "queue").length} | ${also.length} |`,
    "",
    ...all.sort((a, b) => a.to.localeCompare(b.to) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title)).map((m) => `${m.kind.padEnd(5)} ${m.category} -> ${m.to}  ${m.title}`),
  ].join("\n");
  console.log(report);
  if (!apply) return writeFileSync("docs/category-nodes/dry-run.txt", report + "\n");

  const old = cats.get(FOSSILS)!;
  const dump = backup();
  await prisma.$transaction(
    async (tx) => {
      for (const n of NEW) await tx.category.create({ data: { ...n, createdByName: "NotNew Staff" } });
      await tx.category.update({ where: { key: FOSSILS }, data: RENAME });
      await tx.categoryRedirect.create({ data: { fromSlug: old.slug, fromKey: FOSSILS, toKey: FOSSILS, batch: BATCH } });
      for (const m of moves) {
        if (m.kind === "find") {
          await tx.find.update({ where: { id: m.id }, data: { category: m.to } });
          await tx.findMove.create({ data: { findId: m.id, fromKey: m.category, toKey: m.to, rule: "category nodes: title", batch: BATCH } });
        } else await tx.queueItem.update({ where: { id: m.id }, data: { category: m.to } });
      }
      await tx.findCategory.createMany({ data: also.map((m) => ({ findId: m.id, categoryKey: m.to, origin: "AUTOMATED" as const, rule: BATCH })) });
      const detail: Detail = {
        batch: BATCH,
        backup: dump,
        created: NEW.map((n) => n.key),
        renamed: { slug: old.slug, label: old.label, blurb: old.blurb },
        queueMoves: moves.filter((m) => m.kind === "queue").map((m) => [m.id, m.category, m.to]),
        also: also.map((m) => [m.id, m.to]),
      };
      await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: null, actorName: ACTOR, detail: detail as unknown as Prisma.InputJsonValue } });
    },
    { timeout: 120_000 },
  );
  console.log("applied");
}

async function undo(prisma: Client) {
  const log = await prisma.categoryLog.findFirst({ where: { action: "APPLY_TREE", actorName: ACTOR }, orderBy: { createdAt: "desc" } });
  const d = log?.detail as unknown as Detail | undefined;
  if (!d?.created) throw new Error(`${BATCH} isn't applied here`);
  backup();
  await prisma.$transaction(
    async (tx) => {
      for (const m of await tx.findMove.findMany({ where: { batch: BATCH } })) await tx.find.updateMany({ where: { id: m.findId, category: m.toKey }, data: { category: m.fromKey } });
      for (const [id, from, to] of d.queueMoves) await tx.queueItem.updateMany({ where: { id, category: to }, data: { category: from } });
      for (const [findId, categoryKey] of d.also) await tx.findCategory.deleteMany({ where: { findId, categoryKey, rule: BATCH } });
      // Anything filed in a new node since the apply rolls up to its parent, or the delete would be refused.
      for (const n of [...NEW].reverse()) {
        const [was, up] = [{ where: { category: n.key } }, { data: { category: n.parentKey } }];
        await tx.find.updateMany({ ...was, ...up });
        await tx.queueItem.updateMany({ ...was, ...up });
        await tx.savedSearch.updateMany({ ...was, ...up });
        await tx.category.delete({ where: { key: n.key } });
      }
      await tx.categoryRedirect.deleteMany({ where: { batch: BATCH } });
      await tx.category.update({ where: { key: FOSSILS }, data: d.renamed });
      await tx.findMove.deleteMany({ where: { batch: BATCH } });
      await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: null, actorName: ACTOR, detail: { undo: BATCH } } });
    },
    { timeout: 120_000 },
  );
  console.log("undone");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
