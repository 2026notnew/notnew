/**
 * Writes a description for every approved find still on the "Spotted on ..."
 * fallback (plainDescription), through describe.ts like the site's Rewrite.
 * Usage: npx tsx scripts/describe-plain.ts [--limit N] [--concurrency 1|2]
 */
import { isPlainDescription, wordCount } from "../src/lib/sourcing/voices";

async function main() {
  const arg = (f: string, d: number) => {
    const i = process.argv.indexOf(f);
    return i >= 0 ? Number(process.argv[i + 1]) : d;
  };
  const limit = arg("--limit", Infinity);
  const concurrency = Math.min(arg("--concurrency", 1), 2); // the API rate limit, not speed, is the constraint
  const { prisma } = await import("../src/lib/prisma");
  const { redescribe, descriptionsEnabled } = await import("../src/lib/sourcing/describe");
  if (!descriptionsEnabled()) throw new Error("no ANTHROPIC_API_KEY: nothing would be written");
  const finds = await prisma.find.findMany({
    where: { status: "APPROVED", description: { startsWith: "Spotted on " } },
    select: { id: true, title: true, description: true },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
  });
  const todo = finds.filter((f) => isPlainDescription(f.description)).slice(0, limit);
  const tally = { written: 0, failed: 0 };
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < todo.length; i = next++) {
      const f = todo[i];
      const r = await redescribe(f.id).catch(() => "failed" as const);
      tally[r]++;
      const now = (await prisma.find.findUnique({ where: { id: f.id }, select: { description: true, voice: true } }))!;
      console.log(`${i + 1}/${todo.length} ${r} ${now.voice ?? "-"} ${wordCount(now.description)}w · ${f.title.slice(0, 50)} · ${now.description.replace(/\s+/g, " ").slice(0, 80)}`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.log(`plain ${todo.length}: written ${tally.written}, failed ${tally.failed}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
