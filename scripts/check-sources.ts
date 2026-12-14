/**
 * Tries the newer queue sources once and prints what came back, so you can
 * see they work from this server before relying on them. Changes nothing:
 * no database, no queue, no AI.
 *   - every enabled site in src/lib/sourcing/feeds.ts: robots.txt verdict,
 *     the feed's answer, how many posts it has and how many would pass the
 *     queue's filters (photo, $100+, old enough), with a few sample titles;
 *   - Reverb and GSA Auctions, if their keys are in .env.local: one search.
 *
 * Usage: npx tsx scripts/check-sources.ts
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { FEED_SITES } from "../src/lib/sourcing/feeds";
import { feedCandidate, readFeed } from "../src/lib/ingest/forums";
import { reverbAdapter } from "../src/lib/ingest/reverb";
import { gsaAdapter } from "../src/lib/ingest/gsa";
import { screen, toUsd } from "../src/lib/sourcing/filters";
import type { Candidate } from "../src/lib/ingest/types";

const nowYear = new Date().getFullYear();

function summarize(label: string, source: string, candidates: Candidate[]) {
  let pass = 0;
  const why: Record<string, number> = {};
  for (const c of candidates) {
    const v = screen(
      {
        source: c.source ?? source,
        title: c.title,
        priceUsd: c.price ?? toUsd(c.originalPrice ?? null, c.currency),
        imageUrl: c.imageUrl,
        conditionId: c.conditionId,
        yearHint: c.yearHint,
        oldItemsOnly: c.oldItemsOnly,
      },
      { minPrice: 100, excludeWords: [], nowYear },
    );
    if (v.ok) pass++;
    else why[v.reason] = (why[v.reason] ?? 0) + 1;
  }
  const out = Object.entries(why).map(([r, n]) => `${n} ${r}`).join(", ");
  console.log(`  ${label}: ${candidates.length} listings, ${pass} would pass${out ? ` (${out})` : ""}`);
  for (const c of candidates.slice(0, 3)) {
    console.log(`    - ${c.title.slice(0, 70)}${c.price ? ` · $${c.price}` : ""}${c.imageUrl ? "" : " · no photo"}`);
  }
}

async function main() {
  console.log("Forums & niche sites");
  for (const site of FEED_SITES) {
    if (site.enabled === false) {
      console.log(`  ${site.name}: switched off in feeds.ts`);
      continue;
    }
    for (const feed of site.feeds) {
      const r = await readFeed(site, feed);
      const label = `${site.name} ${new URL(feed.url).pathname}`;
      if (!r.ok) console.log(`  ${label}: ${r.why}`);
      else summarize(label, site.source, r.items.map((i) => feedCandidate(site, i)));
    }
  }

  console.log("Reverb");
  if (!reverbAdapter.isConfigured()) console.log("  not configured: add REVERB_API_TOKEN to .env.local");
  else {
    try {
      summarize('"vintage fender"', "REVERB", await reverbAdapter.search({ query: "vintage fender", minPrice: 100, limit: 20 }));
    } catch (e) {
      console.log(`  ${(e as Error).message}`);
    }
  }

  console.log("GSA Auctions");
  if (!gsaAdapter.isConfigured()) console.log("  not configured: add GSA_API_KEY to .env.local");
  else {
    try {
      summarize("all open lots", "GSA_AUCTIONS", await gsaAdapter.search({ query: "*", minPrice: 0, limit: 0 }));
    } catch (e) {
      console.log(`  ${(e as Error).message}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
