/**
 * Rewrites every find whose description narrates the writer's brief
 * (looksLikeMeta), long for featured ones. Usage: npx tsx scripts/fix-meta-descriptions.ts
 */
import { looksLikeMeta, wordCount } from "../src/lib/sourcing/voices";

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { redescribe } = await import("../src/lib/sourcing/describe");
  const finds = await prisma.find.findMany({ select: { id: true, title: true, description: true } });
  const bad = finds.filter((f) => looksLikeMeta(f.description));
  const tally = { written: 0, failed: 0 };
  for (const f of bad) {
    const r = await redescribe(f.id);
    tally[r]++;
    const now = (await prisma.find.findUnique({ where: { id: f.id }, select: { description: true } }))!.description;
    console.log(`  ${r} (${wordCount(now)} words, clean=${!looksLikeMeta(now)}) · ${f.title.slice(0, 50)} · ${now.replace(/\s+/g, " ").slice(0, 70)}`);
  }
  console.log(`needed ${bad.length}: written ${tally.written}, failed ${tally.failed}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
