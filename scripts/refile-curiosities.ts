/**
 * One-off (and repeatable) sort of Curiosities: each find goes where
 * src/lib/curiosities-rules.ts says, else stays. Deletes, merges and rolls up
 * nothing; uses only categories that exist. Dry run unless --apply. Every move
 * writes a FindMove row (batch curiosities-refile-<stamp>) and a CategoryLog
 * row, and --apply writes an undo file. Take a pg_dump first.
 *
 *   tsx scripts/refile-curiosities.ts [--apply] [--limit N]
 *   tsx scripts/refile-curiosities.ts --undo docs/curiosities-refile/undo-<batch>.json [--apply]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { curiositiesRoute } from "../src/lib/curiosities-rules";

const ACTOR = "NotNew Staff";

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const ui = args.indexOf("--undo");
  if (ui >= 0) return undo(prisma, args[ui + 1], apply);

  const valid = new Set((await prisma.category.findMany({ select: { key: true } })).map((c) => c.key));
  const finds = await prisma.find.findMany({
    where: { category: "CURIOSITIES", status: { not: "REJECTED" } },
    select: { id: true, title: true, sourceName: true, sourceSite: true, model: true, models: true, subcategories: true },
  });
  const moves = finds.flatMap((f) => {
    const v = curiositiesRoute(f.title, f.sourceName ?? f.sourceSite, valid);
    return v ? [{ ...f, to: v.category, rule: v.rule }] : [];
  });
  const by = new Map<string, typeof moves>();
  for (const m of moves) by.set(`${m.to}  <- ${m.rule}`, [...(by.get(`${m.to}  <- ${m.rule}`) ?? []), m]);
  const lines = [`${apply ? "" : "(dry run) "}${moves.length} of ${finds.length} Curiosities finds would move; ${finds.length - moves.length} stay`];
  for (const [k, g] of [...by].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`\n${String(g.length).padStart(4)}  ${k}`);
    for (const m of g) lines.push(`        ${(m.sourceName ?? "").slice(0, 28).padEnd(28)} ${m.title.slice(0, 90)}`);
  }
  console.log(lines.join("\n"));
  mkdirSync("docs/curiosities-refile", { recursive: true });
  writeFileSync("docs/curiosities-refile/dry-run.txt", lines.join("\n"));
  if (!apply) return prisma.$disconnect();

  const batch = `curiosities-refile-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const groups = new Map<string, typeof moves>();
  for (const m of moves) groups.set(m.to, [...(groups.get(m.to) ?? []), m]);
  await prisma.$transaction(
    async (tx) => {
      for (const [to, g] of groups) {
        const ids = g.map((m) => m.id);
        await tx.find.updateMany({ where: { id: { in: ids } }, data: { category: to, subcategories: [], model: null, models: [] } });
        await tx.findMove.createMany({ data: g.map((m) => ({ findId: m.id, fromKey: "CURIOSITIES", toKey: to, alsoIn: [], rule: `curiosities: ${m.rule}`, batch })) });
        await tx.categoryLog.create({ data: { action: "MOVE_ITEMS", categoryKey: to, actorName: ACTOR, detail: { count: ids.length, via: "curiosities refile", batch, items: ids.map((id) => ({ kind: "find", id, category: "CURIOSITIES" })) } } });
      }
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  const file = `docs/curiosities-refile/undo-${batch}.json`;
  writeFileSync(file, JSON.stringify({ batch, moves: moves.map((m) => ({ id: m.id, to: m.to, subcategories: m.subcategories, model: m.model, models: m.models })) }));
  console.log(`\nmoved ${moves.length} finds (batch ${batch})\nundo: ${file}`);
  await prisma.$disconnect();
}

async function undo(prisma: Awaited<typeof import("../src/lib/prisma")>["prisma"], file: string, apply: boolean) {
  const u = JSON.parse(readFileSync(file, "utf8")) as { batch: string; moves: { id: string; to: string; subcategories: string[]; model: string | null; models: string[] }[] };
  const here = new Map((await prisma.find.findMany({ where: { id: { in: u.moves.map((m) => m.id) } }, select: { id: true, category: true } })).map((f) => [f.id, f.category]));
  const back = u.moves.filter((m) => here.get(m.id) === m.to);
  console.log(`${apply ? "" : "(dry run) "}${back.length} of ${u.moves.length} finds go back to CURIOSITIES`);
  if (!apply) return prisma.$disconnect();
  await prisma.$transaction(async (tx) => {
    for (const m of back) await tx.find.update({ where: { id: m.id }, data: { category: "CURIOSITIES", subcategories: m.subcategories, model: m.model, models: m.models } });
    await tx.findMove.deleteMany({ where: { batch: u.batch } });
    await tx.categoryLog.create({ data: { action: "MOVE_ITEMS", categoryKey: "CURIOSITIES", actorName: ACTOR, detail: { count: back.length, via: "undo curiosities refile", batch: u.batch } } });
  });
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
