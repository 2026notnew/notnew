/**
 * Long write-ups for every featured find that doesn't have one yet, using the
 * site's description writer (one model call each). New featured finds get
 * theirs when staff mark them; this catches up the ones featured before.
 *
 * Usage: npx tsx scripts/rewrite-featured.ts [--dry-run] [--force]
 */
import { wordCount, FEATURED_MIN_WORDS } from "../src/lib/sourcing/voices";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const force = process.argv.includes("--force");
  const { prisma } = await import("../src/lib/prisma");
  const { describeFeatured } = await import("../src/lib/sourcing/describe");
  const finds = await prisma.find.findMany({
    where: { featured: true, status: "APPROVED" },
    select: { id: true, title: true, description: true },
    orderBy: { createdAt: "desc" },
  });
  const tally = { written: 0, skipped: 0, failed: 0 };
  for (const f of finds) {
    const before = wordCount(f.description);
    if (dryRun) {
      const would = force || before < FEATURED_MIN_WORDS;
      tally[would ? "written" : "skipped"]++;
      console.log(`  ${would ? "would write" : "has one"} (${before} words) · ${f.title.slice(0, 60)}`);
      continue;
    }
    const r = await describeFeatured(f.id, { force });
    tally[r]++;
    const after = r === "written" ? (await prisma.find.findUnique({ where: { id: f.id }, select: { description: true } }))!.description : "";
    console.log(`  ${r}${r === "written" ? ` (${before} -> ${wordCount(after)} words)` : ""} · ${f.title.slice(0, 60)}`);
  }
  console.log(`featured ${finds.length}: written ${tally.written}, skipped ${tally.skipped}, failed ${tally.failed}${dryRun ? " (dry run)" : ""}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
