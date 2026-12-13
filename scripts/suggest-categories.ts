/**
 * Nightly: count items per importer theme (keyword rules) across categories and
 * record themes at or over the threshold as suggestions on /admin/categories.
 * Creates nothing; a moderator's click does that. No network, no AI.
 *
 *   tsx scripts/suggest-categories.ts [--dry-run]
 */
import { prisma } from "../src/lib/prisma";
import { SUGGEST, themeCounts } from "../src/lib/children";

const dry = process.argv.includes("--dry-run");

async function main() {
  const [finds, queue, existing] = await Promise.all([
    prisma.find.findMany({ where: { status: { not: "REJECTED" } }, select: { category: true, title: true, theme: true } }),
    prisma.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] } }, select: { category: true, title: true, theme: true } }),
    prisma.category.findMany({ select: { key: true, slug: true, theme: true } }),
  ]);
  const found = themeCounts([...finds, ...queue], existing);
  const now = new Date();
  console.log(`${now.toISOString()} threshold ${SUGGEST.threshold}: ${found.length} theme(s)${dry ? " (dry run)" : ""}`);
  for (const t of found) {
    const breakdown = Object.entries(t.breakdown).map(([k, n]) => `${k}:${n}`);
    console.log(`  ${t.theme}: ${t.count} (${breakdown.join(", ")}; ${t.movable} would move)  e.g. ${t.examples.slice(0, 3).join(" | ")}`);
    if (dry) continue;
    // A dismissed or created suggestion keeps its status; only the numbers refresh.
    await prisma.categorySuggestion.upsert({
      where: { theme: t.theme },
      create: { theme: t.theme, count: t.count, breakdown, examples: t.examples, computedAt: now },
      update: { count: t.count, breakdown, examples: t.examples, computedAt: now },
    });
  }
  if (!dry) {
    // An open suggestion that fell back under the threshold stops showing.
    await prisma.categorySuggestion.updateMany({
      where: { status: "OPEN", theme: { notIn: found.map((t) => t.theme) } },
      data: { count: 0, computedAt: now },
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
