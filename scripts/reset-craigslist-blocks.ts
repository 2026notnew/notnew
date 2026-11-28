/**
 * One-off: puts back Craigslist finds that the listing checker may have
 * marked "Too Late" because Craigslist sent a block page instead of the
 * posting. Before this fix a block page could only do that if it came with a
 * 404 or 410, and then only as "is gone" (NOT_FOUND): the other reasons need
 * Craigslist's own removed-posting text, which a block page doesn't have.
 *
 * Lists those finds and changes nothing, unless you add --apply. Each reset
 * keeps a revision (so it can be undone from the find's history) and clears
 * the find's last check, so it's checked again once Craigslist answers.
 *
 * Usage: npx tsx scripts/reset-craigslist-blocks.ts
 *        npx tsx scripts/reset-craigslist-blocks.ts --since 2026-11-01
 *        npx tsx scripts/reset-craigslist-blocks.ts --apply
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const BOT_NAME = "notnew-bot (Craigslist block reset)";

async function main() {
  const apply = process.argv.includes("--apply");
  const sinceArg = process.argv[process.argv.indexOf("--since") + 1];
  const since = process.argv.includes("--since") ? new Date(sinceArg ?? "") : null;
  if (since && Number.isNaN(since.getTime())) throw new Error("--since needs a date, e.g. 2026-11-01");

  // Dynamic imports so env is loaded before the Prisma client initializes.
  const { prisma } = await import("../src/lib/prisma");
  const { snapshotOf } = await import("../src/lib/find-snapshot");

  // sourceGoneReason is only ever set by the checker; a staff call clears it.
  const where = {
    sourceSite: "CRAIGSLIST" as const,
    availability: "SOLD" as const,
    sourceGoneReason: "NOT_FOUND",
    ...(since ? { sourceGoneAt: { gte: since } } : {}),
  };
  const finds = await prisma.find.findMany({ where, orderBy: { sourceGoneAt: "asc" } });

  console.log(`${finds.length} Craigslist find(s) marked Too Late as "is gone"${since ? ` since ${sinceArg}` : ""}:`);
  for (const f of finds) {
    console.log(`  ${f.sourceGoneAt?.toISOString().slice(0, 16) ?? "?"}  ${f.id}  ${f.title.slice(0, 60)}`);
    console.log(`      ${f.url}`);
  }
  if (!finds.length) return;
  if (!apply) {
    console.log("Nothing changed. Open a few of these links in your browser; if they're still up, rerun with --apply.");
    return;
  }

  let reset = 0;
  for (const f of finds) {
    const [, r] = await prisma.$transaction([
      prisma.findRevision.create({
        data: { findId: f.id, snapshot: snapshotOf(f), editorName: BOT_NAME },
      }),
      // Only if it's still as listed; staff decisions made meanwhile win.
      prisma.find.updateMany({
        where: { ...where, id: f.id },
        data: {
          availability: "AVAILABLE",
          sourceGoneAt: null,
          sourceGoneReason: null,
          sourceCheckedAt: null,
        },
      }),
    ]);
    reset += r.count;
  }
  console.log(`Reset ${reset} find(s) to available.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
