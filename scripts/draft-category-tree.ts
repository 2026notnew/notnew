/**
 * Print the draft category tree (config/category-draft.json) with counts from
 * the items in Curiosities today. Read-only. --unplaced lists what stays.
 */
import { prisma } from "../src/lib/prisma";
import { DRAFT, draftCounts, placeInDraft } from "../src/lib/category-draft";

async function main() {
  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: "CURIOSITIES", status: { not: "REJECTED" } }, select: { title: true, url: true, theme: true } }),
    prisma.queueItem.findMany({ where: { category: "CURIOSITIES", status: { in: ["POOL", "QUEUED"] } }, select: { title: true, url: true, theme: true } }),
  ]);
  const items = [...finds, ...queue];
  const { counts, unplaced } = draftCounts(items);
  console.log(`Curiosities now: ${items.length} (${finds.length} finds, ${queue.length} queued)`);
  const depth = (k?: string): number => (k ? 1 + depth(DRAFT.nodes.find((n) => n.key === k)?.parentKey) : 0);
  for (const c of counts) {
    const pad = "  ".repeat(depth(c.node.parentKey));
    console.log(`${pad}${c.node.label}${c.node.existing ? " (exists)" : ""}: ${c.total}${c.total !== c.own ? ` (${c.own} direct)` : ""}${c.examples.length ? `  e.g. ${c.examples.slice(0, 3).join(" | ")}` : ""}`);
  }
  console.log(`Stays in Curiosities: ${unplaced.length}`);
  if (process.argv.includes("--unplaced")) for (const t of unplaced) console.log(`  - ${t}`);
  if (process.argv.includes("--why")) for (const it of items) console.log(`${placeInDraft(it)?.key ?? "-"} ${placeInDraft(it)?.why ?? ""} | ${it.title}`);
}

main().finally(() => prisma.$disconnect());
