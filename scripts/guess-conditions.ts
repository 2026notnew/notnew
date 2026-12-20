/**
 * Guess a condition for imported finds and waiting queue items that are still
 * Unknown, from the title and the seller's own text (src/lib/condition.ts).
 * Never touches a condition someone set, or finds people posted. Our written
 * descriptions are not read: they're in a writer's voice, not the seller's.
 * Dry run unless --apply; the dry run prints counts and a few examples each.
 *
 * Usage: npx tsx scripts/guess-conditions.ts [--apply]
 */
import dotenv from "dotenv";
import { prisma } from "../src/lib/prisma";
import { CONDITION_LABELS, guessCondition, type ConditionKey } from "../src/lib/condition";
dotenv.config({ path: ".env.local" });

const apply = process.argv.includes("--apply");

async function main() {
  const finds = await prisma.find.findMany({
    where: { condition: "UNKNOWN", autoIngested: true },
    select: { id: true, title: true, sellerText: true },
  });
  const queue = await prisma.queueItem.findMany({
    where: { condition: "UNKNOWN", status: { in: ["POOL", "QUEUED"] } },
    select: { id: true, title: true, sellerText: true },
  });

  const plan = (rows: { id: string; title: string; sellerText: string | null }[]) =>
    rows.map((r) => ({ ...r, condition: guessCondition(r.title, r.sellerText) })).filter((r) => r.condition !== "UNKNOWN");
  const f = plan(finds);
  const q = plan(queue);

  for (const [name, rows, total] of [["Finds", f, finds.length], ["Queue items", q, queue.length]] as const) {
    console.log(`${name}: ${rows.length} of ${total} unknown get a guess`);
    const by = new Map<ConditionKey, typeof rows>();
    for (const r of rows) by.set(r.condition, [...(by.get(r.condition) ?? []), r]);
    for (const [c, list] of by) {
      console.log(`  ${CONDITION_LABELS[c]}: ${list.length}`);
      for (const r of list.slice(0, 5)) console.log(`    · ${r.title.slice(0, 90)}`);
    }
  }
  if (!apply) {
    console.log("Dry run. Run with --apply to save.");
    return;
  }
  for (const c of new Set([...f, ...q].map((r) => r.condition))) {
    await prisma.find.updateMany({ where: { id: { in: f.filter((r) => r.condition === c).map((r) => r.id) }, condition: "UNKNOWN" }, data: { condition: c } });
    await prisma.queueItem.updateMany({ where: { id: { in: q.filter((r) => r.condition === c).map((r) => r.id) }, condition: "UNKNOWN" }, data: { condition: c } });
  }
  console.log(`Saved ${f.length} finds and ${q.length} queue items.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
