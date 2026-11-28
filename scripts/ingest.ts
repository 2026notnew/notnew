/**
 * Daily job, intended for a scheduler (cron / launchd / EventBridge):
 *   1. re-check live eBay, Etsy and Craigslist finds and mark gone ones
 *      "Too Late" (Craigslist relistings get their link moved instead);
 *   2. run automated ingestion of new finds.
 * The check goes first so a relisted Craigslist posting is linked to its
 * existing find before ingestion could import it as a new one.
 *
 * Usage: npx tsx scripts/ingest.ts               check, then ingest
 *        npx tsx scripts/ingest.ts --check-only  just the listing check
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

async function main() {
  const checkOnly = process.argv.includes("--check-only");

  // Dynamic imports so env is loaded before the Prisma client initializes.
  const { sweepListings } = await import("../src/lib/ingest/check");
  const c = await sweepListings();
  console.log(`Listing check: ${c.checked} checked`);
  for (const [source, t] of Object.entries(c.bySource)) {
    console.log(
      `  ${source}: ${t.live} live, ${t.gone} gone, ${t.relisted} relisted, ${t.unknown} no answer`,
    );
  }
  for (const s of c.stopped) console.log(`  ${s}: stopped after repeated blocks`);
  for (const n of c.notes) console.log(`  ${n}`);
  if (checkOnly) return;

  const { runIngestion } = await import("../src/lib/ingest/run");
  const r = await runIngestion();
  console.log(
    `Ingestion done: +${r.added} added, ${r.skipped} skipped${
      r.capReached ? " (daily cap reached)" : ""
    }`,
  );
  for (const s of r.perSearch) {
    console.log(`  ${s.source} "${s.query}": +${s.added}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("Ingestion failed:", e);
    process.exit(1);
  });
