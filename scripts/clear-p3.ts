/**
 * Re-checks the queue items held by P3 ("photo didn't load at import") and
 * clears the hold on the ones whose photo reads fine now. Dry run by default.
 * Usage: npx tsx scripts/clear-p3.ts [--apply] [--undo FILE]
 * --apply writes docs/clear-p3/undo-<time>.json first; --undo restores the holds from it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { probeImageSizeTwice } from "../src/lib/image-size";

const arg = (f: string) => process.argv.indexOf(f);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  if (arg("--undo") >= 0) {
    const rows: { id: string; ruleId: string; holdReason: string | null }[] = JSON.parse(readFileSync(process.argv[arg("--undo") + 1], "utf8"));
    for (const r of rows) await prisma.queueItem.updateMany({ where: { id: r.id, status: "QUEUED", ruleId: null }, data: { ruleId: r.ruleId, holdReason: r.holdReason } });
    console.log(`restored ${rows.length} holds`);
    await prisma.$disconnect();
    return;
  }
  const held = await prisma.queueItem.findMany({
    where: { status: "QUEUED", ruleId: "P3" },
    select: { id: true, title: true, imageUrl: true, sourceName: true, ruleId: true, holdReason: true },
  });
  const ok: typeof held = [];
  const still: Record<string, number> = {};
  let k = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (k < held.length) {
        const q = held[k++];
        const size = await probeImageSizeTwice(q.imageUrl, { userAgent: UA });
        if (size) ok.push(q);
        else still[q.sourceName ?? "-"] = (still[q.sourceName ?? "-"] ?? 0) + 1;
      }
    }),
  );
  console.log(`P3 holds: ${held.length}; photo reads now: ${ok.length}; still failing: ${held.length - ok.length} ${JSON.stringify(still)}`);
  if (arg("--apply") < 0) {
    await prisma.$disconnect();
    return;
  }
  mkdirSync("docs/clear-p3", { recursive: true });
  const file = `docs/clear-p3/undo-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(ok.map((q) => ({ id: q.id, ruleId: q.ruleId, holdReason: q.holdReason })), null, 1));
  const r = await prisma.queueItem.updateMany({ where: { id: { in: ok.map((q) => q.id) }, status: "QUEUED", ruleId: "P3" }, data: { ruleId: null, holdReason: null } });
  console.log(`cleared ${r.count}; undo with: npx tsx scripts/clear-p3.ts --undo ${file}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
