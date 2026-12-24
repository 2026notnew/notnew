/**
 * Moves listed finds and queue items between categories, from a TSV with
 * columns kind (find|queue), id, from, to. Each update is filtered on the old
 * category, so an item someone already moved is left alone, and swapping the
 * from and to columns undoes it. Logged as MOVE_ITEMS. Dry run unless --apply.
 *
 * Usage: npx tsx scripts/move-items.ts file.tsv [--apply]
 */
import { readFileSync } from "node:fs";

async function main() {
  const apply = process.argv.includes("--apply");
  const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").slice(1).map((l) => {
    const [kind, id, from, to] = l.split("\t");
    return { kind, id, from, to };
  });
  const { prisma } = await import("../src/lib/prisma");
  const keys = new Set((await prisma.category.findMany({ select: { key: true } })).map((c) => c.key));
  for (const r of rows) if (!keys.has(r.to) || !["find", "queue"].includes(r.kind)) throw new Error(`bad row ${r.id}: ${r.kind} -> ${r.to}`);
  let moved = 0;
  for (const r of rows) {
    const where = { id: r.id, category: r.from };
    const n = r.kind === "find" ? await prisma.find.count({ where }) : await prisma.queueItem.count({ where });
    console.log(`  ${n ? (apply ? "moved" : "would move") : "not in " + r.from + ", skipped"}: ${r.kind} ${r.id} ${r.from} -> ${r.to}`);
    if (!n || !apply) continue;
    const data = { category: r.to, subcategories: [] as string[] };
    await prisma.$transaction([
      r.kind === "find" ? prisma.find.updateMany({ where, data }) : prisma.queueItem.updateMany({ where, data }),
      prisma.categoryLog.create({
        data: { action: "MOVE_ITEMS", categoryKey: r.to, detail: { count: 1, via: "move-items", items: [{ kind: r.kind, id: r.id, category: r.from }] }, actorName: "NotNew Staff" },
      }),
    ]);
    moved++;
  }
  console.log(`${rows.length} rows, ${apply ? `${moved} moved` : "dry run"}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
