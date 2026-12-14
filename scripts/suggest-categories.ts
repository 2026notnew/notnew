/**
 * Nightly: count items per importer theme (keyword rules) across categories and
 * record themes at or over the threshold as suggestions on /admin/categories.
 * Creates nothing; a moderator's click does that. No network, no AI. The same
 * job runs from the "Check for new categories" button (src/lib/suggest-run.ts).
 *
 *   tsx scripts/suggest-categories.ts [--dry-run]
 */
import { prisma } from "../src/lib/prisma";
import { SUGGEST } from "../src/lib/children";
import { runCategorySuggestions } from "../src/lib/suggest-run";

const dry = process.argv.includes("--dry-run");

async function main() {
  const run = await runCategorySuggestions(prisma, { dry });
  const now = new Date().toISOString();
  if (run.busy) {
    console.log(`${now} another suggestion run is going; skipped`);
    return;
  }
  console.log(
    `${now} threshold ${SUGGEST.threshold}: ${run.themes.length} theme(s), ${run.newlyShown.length} new` +
      `${run.newlyShown.length ? ` (${run.newlyShown.join(", ")})` : ""}` +
      `${run.discovered.length ? `; word count found ${run.discovered.join(", ")}` : ""}${dry ? " (dry run)" : ""}`,
  );
  for (const t of run.themes) {
    console.log(`  ${t.theme}: ${t.count} (${t.breakdown.join(", ")}; ${t.movable} would move)  e.g. ${t.examples.slice(0, 3).join(" | ")}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
