/**
 * Daily job, intended for a scheduler (cron / launchd / EventBridge):
 *   1. re-check live finds from every source (not Facebook) and mark gone ones
 *      "Too Late" (Craigslist relistings get their link moved instead);
 *   2. fill the daily finds queue (src/lib/sourcing/run.ts): fetch the newest
 *      listings for every saved search, filter, and queue the day's best
 *      for you to approve or skip at /admin/queue.
 * The check goes first so a relisted Craigslist posting is linked to its
 * existing find before the queue could offer it as a new one.
 *
 * Usage: npx tsx scripts/ingest.ts               check, then fill the queue
 *        npx tsx scripts/ingest.ts --check-only  just the listing check
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const MANY_GONE = 10;

async function main() {
  const checkOnly = process.argv.includes("--check-only");

  // Dynamic imports so env is loaded before the Prisma client initializes.
  const { sweepListings } = await import("../src/lib/ingest/check");
  const { markEndedAuctions } = await import("../src/lib/ingest/auction-end");
  const over = await markEndedAuctions();
  if (over) console.log(`Auctions ended: ${over} marked Too Late`);
  const c = await sweepListings();
  console.log(`Listing check: ${c.checked} checked of ${c.due} due`);
  for (const [source, t] of Object.entries(c.bySource)) {
    console.log(
      `  ${source}: ${t.live} live, ${t.gone} gone, ${t.relisted} relisted, ${t.unknown} no answer`,
    );
  }
  for (const [source, n] of Object.entries(c.noKeys)) console.log(`  ${source}: ${n} more due but not checked, API keys not set`);
  console.log(`  answered only as Chrome after a refusal: ${c.viaBrowser}`);
  const refusing = Object.entries(c.byHost).filter(([, h]) => h.refused > 0).sort((a, b) => b[1].refused - a[1].refused);
  // 429 is a rate limit (slow down, or another job was asking at the same time); 403 is a refusal.
  const said = (r: Record<string, number>) => Object.entries(r).map(([why, n]) => `${why} x${n}`).join("; ");
  if (refusing.length) console.log(`  still refusing: ${refusing.map(([host, h]) => `${host} ${h.refused}/${h.refused + h.answered} (${said(h.refusals)})`).join(", ")}`);
  const unclear = Object.entries(c.byHost).filter(([, h]) => h.unclear > 0).sort((a, b) => b[1].unclear - a[1].unclear);
  // A shop answering with an error status (e.g. Shopify's 402 for a closed store)
  // needs a different look than a page that loaded without stating availability.
  const errored = unclear.filter(([, h]) => h.why?.startsWith("HTTP "));
  const silent = unclear.filter(([, h]) => !h.why?.startsWith("HTTP "));
  const list = (rows: typeof unclear) => rows.map(([host, h]) => `${host} ${h.unclear} (${h.why})`).join(", ");
  if (errored.length) console.log(`  answered with an error status: ${list(errored)}`);
  if (silent.length) console.log(`  answered but page doesn't say: ${list(silent)}`);
  // Many finds gone at one shop in one night is more often a bad URL pattern or a
  // site change than a sell-out (2026-12-21: 98 doubled thevintagetoolshoppe.com URLs).
  const manyGone = Object.entries(c.byHost).filter(([, h]) => h.gone >= MANY_GONE).sort((a, b) => b[1].gone - a[1].gone);
  if (manyGone.length) console.log(`  many gone at one shop, open two before trusting: ${manyGone.map(([host, h]) => `${host} ${h.gone}/${h.answered}`).join(", ")}`);
  for (const s of c.stopped) console.log(`  ${s}: stopped after repeated blocks, ${c.leftUnchecked[s] ?? 0} left unchecked`);
  const left = Object.values(c.leftUnchecked).reduce((a, b) => a + b, 0);
  if (left) console.log(`  left unchecked at stopped shops: ${left}`);
  for (const n of c.notes) console.log(`  ${n}`);
  if (checkOnly) return;

  const { runSourcing } = await import("../src/lib/sourcing/run");
  const r = await runSourcing();
  console.log(
    `Queue: ${r.queued} queued (${r.queuedAbroad} abroad), ${r.queuedToday} today in all, ` +
      `${r.added} new candidates from ${r.fetched} listings, ${r.poolSize} in reserve`,
  );
  if (r.expired || r.dropped) {
    console.log(`  ${r.expired} unreviewed expired, ${r.dropped} stale reserve rows dropped`);
  }
  const filtered = Object.entries(r.filtered).map(([why, n]) => `${n} ${why}`);
  if (filtered.length) console.log(`  Filtered out: ${filtered.join(", ")}`);
  for (const s of r.perSearch) {
    console.log(
      `  ${s.source} "${s.query}" (${s.market}): ${s.failed ? "failed" : `${s.fetched} fetched, +${s.kept} kept`}`,
    );
  }
  for (const n of r.notes) console.log(`  ${n}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("Ingestion failed:", e);
    process.exit(1);
  });
