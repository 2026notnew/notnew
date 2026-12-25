/**
 * Pulls invented-character lines ("a neighbor let me borrow...", "my uncle...") out of
 * published descriptions and leaves the rest of the text alone. Dry run by default.
 * Usage: npx tsx scripts/strip-invented.ts [--apply] [--sample N] [--undo FILE]
 *   --apply   write the changes; keeps a FindRevision per find and an undo file in docs/strip-invented/
 *   --undo F  put the original descriptions from that undo file back
 * Descriptions where nothing would be left (under 20 characters or 15 words) are listed, never changed:
 * they need a rewrite (scripts/describe-plain.ts style) instead.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { characterSentences, sentences, wordCount } from "../src/lib/sourcing/voices";
import { snapshotOf } from "../src/lib/find-snapshot";

const arg = (f: string) => process.argv.indexOf(f);

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  if (arg("--undo") >= 0) {
    const rows: { id: string; description: string }[] = JSON.parse(readFileSync(process.argv[arg("--undo") + 1], "utf8"));
    for (const r of rows) await prisma.find.update({ where: { id: r.id }, data: { description: r.description } });
    console.log(`restored ${rows.length}`);
    await prisma.$disconnect();
    return;
  }
  const apply = arg("--apply") >= 0;
  const sample = arg("--sample") >= 0 ? Number(process.argv[arg("--sample") + 1]) : 8;
  const finds = await prisma.find.findMany({
    where: { status: "APPROVED", voice: { in: ["uncle", "time_traveler", "out_there", "auctioneer", "investor", "humorous", "snarky"] } },
    select: { id: true, title: true, description: true, voice: true },
  });
  const change: { id: string; title: string; voice: string | null; before: string; after: string; cut: string[] }[] = [];
  const rewrite: { id: string; title: string; voice: string | null }[] = [];
  for (const f of finds) {
    const cut = characterSentences(f.description);
    if (!cut.length) continue;
    const after = sentences(f.description).filter((s) => !cut.includes(s)).join(" ");
    if (after.length < 20 || wordCount(after) < 15) rewrite.push({ id: f.id, title: f.title, voice: f.voice });
    else change.push({ id: f.id, title: f.title, voice: f.voice, before: f.description, after, cut });
  }
  const byVoice: Record<string, number> = {};
  for (const c of change) byVoice[c.voice ?? "-"] = (byVoice[c.voice ?? "-"] ?? 0) + 1;
  console.log(`checked ${finds.length} finds: ${change.length} would lose character lines ${JSON.stringify(byVoice)}, ${rewrite.length} would be left too short (need a rewrite)`);
  for (const c of change.slice(0, sample)) console.log(`\n${c.id} [${c.voice}] ${c.title}\n  CUT:   ${c.cut.join(" | ")}\n  AFTER: ${c.after}`);
  if (!apply) {
    await prisma.$disconnect();
    return;
  }
  mkdirSync("docs/strip-invented", { recursive: true });
  const file = `docs/strip-invented/undo-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(change.map((c) => ({ id: c.id, description: c.before })), null, 1));
  for (const c of change) {
    const find = await prisma.find.findUnique({ where: { id: c.id } });
    if (!find || find.description !== c.before) continue;
    await prisma.$transaction([
      prisma.findRevision.create({ data: { findId: c.id, snapshot: snapshotOf(find), editorName: "strip invented characters" } }),
      prisma.find.update({ where: { id: c.id }, data: { description: c.after } }),
    ]);
  }
  console.log(`applied ${change.length}; undo with: npx tsx scripts/strip-invented.ts --undo ${file}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
