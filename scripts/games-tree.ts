/**
 * Toys & Games > Games (2026-12-30): one level-2 "Games" with Board Games, Card Games, Trading Card Games,
 * Role-Playing & Wargames, Puzzles and Video Games & Consoles beneath it (level 3). Chris's rule: Games stays at
 * 3 levels, so the level-4 children (Pokémon, Nintendo...) are folded into chips afterwards by
 * scripts/fold-children.ts (--parent GAMES_TOYS_TRADING_CARD_GAMES, then --parent VIDEO_GAMES).
 *
 * Steps (one transaction with --apply):
 *   - creates Games, Card Games, Puzzles, Role-Playing & Wargames;
 *   - re-parents Board Games, Trading Card Games and Video Games & Consoles under Games (slugs unchanged, so no redirects);
 *   - sorts Board Games' finds and queue items by title: books -> Rare Books, RPG books and boxed sets ->
 *     Role-Playing & Wargames, card games, jigsaws; the rest stays in Board Games. Finds logged as FindMove batch.
 * Dry run by default (writes docs/games-tree/). --undo restores parents, moves items back, deletes the new categories.
 *
 * Usage (app folder): node ../deploy/with-env.mjs . npx tsx scripts/games-tree.ts [--apply | --undo]
 */
import { mkdirSync, writeFileSync } from "node:fs";

const BATCH = "games-tree-2026-12-30";
const ACTOR = "games-tree.ts";
const GAMES = "GAMES_TOYS_GAMES";
const BOARD = "GAMES_TOYS_RPG"; // legacy key; the label is Board Games
const NEW = [
  { key: GAMES, slug: "games", label: "Games", sortOrder: 0, blurb: "Board games, card games, trading card games, role-playing and wargames, puzzles and video games." },
  { key: "GAMES_TOYS_GAMES_CARD", slug: "card-games", label: "Card Games", sortOrder: 2, blurb: "Vintage and antique playing-card games, from Victorian parlor games to mid-century boxed sets." },
  { key: "GAMES_TOYS_GAMES_RPG_WARGAMES", slug: "role-playing-wargames", label: "Role-Playing & Wargames", sortOrder: 4, blurb: "Tabletop role-playing games, their rulebooks, modules and accessories, and miniature and paper wargames." },
  { key: "GAMES_TOYS_GAMES_PUZZLES", slug: "puzzles", label: "Puzzles", sortOrder: 5, blurb: "Vintage jigsaw, wooden and mechanical puzzles." },
];
const REPARENT = [
  { key: BOARD, sortOrder: 1 },
  { key: "GAMES_TOYS_TRADING_CARD_GAMES", sortOrder: 3 },
  { key: "VIDEO_GAMES", sortOrder: 6 },
];

const RPG = /dungeons\s*(&|and)\s*dragons|\bd&d\b|call of cthulhu|rolemaster|\brpg\b|sovereign stone|dungeon master|dungeon #|city state of the invincible|role-playing/i;
const BOOK = /\b(hardbacks?|paperbacks?|folio)\b/i;
const PUZZLE = /jigsaw|puzzle/i;
const CARD = /card game/i;

export function target(title: string): string {
  if (RPG.test(title)) return "GAMES_TOYS_GAMES_RPG_WARGAMES";
  if (BOOK.test(title)) return "RARE_BOOKS";
  if (PUZZLE.test(title)) return "GAMES_TOYS_GAMES_PUZZLES";
  if (CARD.test(title)) return "GAMES_TOYS_GAMES_CARD";
  return BOARD;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  if (process.argv.includes("--undo")) return undoIt(prisma);
  if (await prisma.findMove.count({ where: { batch: BATCH } })) throw new Error(`${BATCH} already applied; --undo first`);
  for (const n of NEW) if (await prisma.category.findFirst({ where: { OR: [{ key: n.key }, { slug: n.slug }] } })) throw new Error(`${n.key}/${n.slug} already exists`);
  const prior = await prisma.category.findMany({ where: { key: { in: REPARENT.map((r) => r.key) } }, select: { key: true, label: true, parentKey: true, sortOrder: true } });
  if (prior.length !== REPARENT.length) throw new Error("a category to re-parent is missing");

  const finds = await prisma.find.findMany({ where: { category: BOARD }, select: { id: true, title: true, status: true } });
  const queue = await prisma.queueItem.findMany({ where: { category: BOARD }, select: { id: true, title: true, status: true } });
  const moves = [
    ...finds.map((f) => ({ kind: "find" as const, id: f.id, title: f.title, status: f.status, to: target(f.title) })),
    ...queue.map((q) => ({ kind: "queue" as const, id: q.id, title: q.title, status: q.status, to: target(q.title) })),
  ].filter((m) => m.to !== BOARD);

  const tally = (kind: string) => {
    const c = new Map<string, number>();
    for (const m of moves.filter((x) => x.kind === kind)) c.set(m.to, (c.get(m.to) ?? 0) + 1);
    return [...c].map(([k, n]) => `${k} ${n}`).join(", ");
  };
  const report = [
    `Games tree. ${apply ? "APPLIED" : "DRY RUN"} batch ${BATCH}`,
    ``,
    `New categories under Toys & Games: ${NEW.map((n) => `${n.label} (${n.slug})`).join(", ")}`,
    `Re-parented under Games (slugs unchanged): ${prior.map((p) => p.label).join(", ")}`,
    ``,
    `Board Games holds ${finds.length} finds + ${queue.length} queue items; ${moves.length} items leave it.`,
    `  finds : ${tally("find")}`,
    `  queue : ${tally("queue")}`,
    `  staying in Board Games: ${finds.length - moves.filter((m) => m.kind === "find").length} finds, ${queue.length - moves.filter((m) => m.kind === "queue").length} queue`,
    ``,
    ...moves.sort((a, b) => a.to.localeCompare(b.to) || a.title.localeCompare(b.title)).map((m) => `${m.kind.padEnd(5)} ${m.to.padEnd(30)} ${m.title.slice(0, 100)}`),
    ``,
    `Staying in Board Games (finds):`,
    ...finds.filter((f) => target(f.title) === BOARD).map((f) => `  ${f.title.slice(0, 100)}`),
  ].join("\n");
  console.log(report);
  mkdirSync("docs/games-tree", { recursive: true });
  writeFileSync("docs/games-tree/dry-run.txt", report + "\n");
  writeFileSync("docs/games-tree/moves.tsv", moves.map((m) => [m.kind, m.id, BOARD, m.to, m.title].join("\t")).join("\n") + "\n");
  if (!apply) return prisma.$disconnect();

  await prisma.$transaction(
    async (tx) => {
      for (const n of NEW) await tx.category.create({ data: { ...n, parentKey: n.key === GAMES ? "GAMES_TOYS" : GAMES, createdByName: "NotNew Staff" } });
      for (const r of REPARENT) await tx.category.update({ where: { key: r.key }, data: { parentKey: GAMES, sortOrder: r.sortOrder } });
      for (const m of moves) {
        if (m.kind === "find") {
          await tx.find.update({ where: { id: m.id }, data: { category: m.to, model: null, subcategories: [] } });
          await tx.findMove.create({ data: { findId: m.id, fromKey: BOARD, toKey: m.to, rule: "games tree: sort Board Games", batch: BATCH } });
        } else {
          await tx.queueItem.update({ where: { id: m.id }, data: { category: m.to, model: null } });
        }
      }
      await tx.categoryLog.create({
        data: { action: "APPLY_TREE", categoryKey: GAMES, actorName: ACTOR, detail: { batch: BATCH, created: NEW.map((n) => n.key), prior, queueMoves: moves.filter((m) => m.kind === "queue").map((m) => [m.id, BOARD]) } },
      });
    },
    { timeout: 120_000 },
  );
  console.log("applied");
  await prisma.$disconnect();
}

async function undoIt(prisma: (typeof import("../src/lib/prisma"))["prisma"]) {
  const log = await prisma.categoryLog.findFirst({ where: { action: "APPLY_TREE", actorName: ACTOR, detail: { path: ["batch"], equals: BATCH } }, orderBy: { createdAt: "desc" } });
  if (!log) throw new Error(`${BATCH} isn't applied here`);
  const d = log.detail as unknown as { created: string[]; prior: { key: string; parentKey: string | null; sortOrder: number }[]; queueMoves: [string, string][] };
  await prisma.$transaction(
    async (tx) => {
      for (const m of await tx.findMove.findMany({ where: { batch: BATCH } })) await tx.find.updateMany({ where: { id: m.findId, category: m.toKey }, data: { category: m.fromKey, model: null } });
      for (const [id, from] of d.queueMoves) await tx.queueItem.updateMany({ where: { id }, data: { category: from, model: null } });
      for (const p of d.prior) await tx.category.update({ where: { key: p.key }, data: { parentKey: p.parentKey, sortOrder: p.sortOrder } });
      await tx.findMove.deleteMany({ where: { batch: BATCH } });
      await tx.categoryRedirect.deleteMany({ where: { fromKey: { in: d.created } } });
      await tx.category.deleteMany({ where: { key: { in: d.created.filter((k) => k !== GAMES) } } });
      await tx.category.deleteMany({ where: { key: GAMES } });
      await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: GAMES, actorName: ACTOR, detail: { undo: BATCH } } });
    },
    { timeout: 120_000 },
  );
  console.log("undone");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
