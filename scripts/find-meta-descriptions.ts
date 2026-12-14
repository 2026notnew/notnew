/**
 * Lists finds whose description narrates the writer's brief (looksLikeMeta).
 * Usage: npx tsx scripts/find-meta-descriptions.ts [--ids]
 */
import { looksLikeMeta } from "../src/lib/sourcing/voices";

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const finds = await prisma.find.findMany({ select: { id: true, status: true, featured: true, title: true, description: true } });
  const bad = finds.filter((f) => looksLikeMeta(f.description));
  for (const f of bad) {
    if (process.argv.includes("--ids")) console.log(f.id);
    else console.log(`${f.id} ${f.status}${f.featured ? " featured" : ""} · ${f.title.slice(0, 40)} · ${f.description.replace(/\s+/g, " ").slice(0, 90)}`);
  }
  if (!process.argv.includes("--ids")) console.log(`${bad.length} of ${finds.length}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
