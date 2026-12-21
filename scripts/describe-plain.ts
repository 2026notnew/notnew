/**
 * Writes a description for every approved find still on the "Spotted on ..."
 * fallback (plainDescription), as Message Batches (describe.ts redescribeMany), not parallel calls.
 * Usage: npx tsx scripts/describe-plain.ts [--limit N]
 */
import { isPlainDescription } from "../src/lib/sourcing/voices";

async function main() {
  const arg = (f: string, d: number) => {
    const i = process.argv.indexOf(f);
    return i >= 0 ? Number(process.argv[i + 1]) : d;
  };
  const limit = arg("--limit", Infinity);
  const { prisma } = await import("../src/lib/prisma");
  const { redescribeMany, descriptionsEnabled } = await import("../src/lib/sourcing/describe");
  if (!descriptionsEnabled()) throw new Error("no ANTHROPIC_API_KEY: nothing would be written");
  const finds = await prisma.find.findMany({
    where: { status: "APPROVED", description: { startsWith: "Spotted on " } },
    select: { id: true, title: true, description: true },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
  });
  const todo = finds.filter((f) => isPlainDescription(f.description)).slice(0, limit);
  // One batch per chunk of 1000 (a batch takes up to 100,000), no parallel calls.
  const tally = { written: 0, failed: 0 };
  for (let i = 0; i < todo.length; i += 1000) {
    const t = await redescribeMany(todo.slice(i, i + 1000).map((f) => f.id), (l) => console.log(l));
    tally.written += t.written;
    tally.failed += t.failed;
    console.log(`${Math.min(i + 1000, todo.length)}/${todo.length} written ${tally.written}, failed ${tally.failed}`);
  }
  console.log(`plain ${todo.length}: written ${tally.written}, failed ${tally.failed}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
