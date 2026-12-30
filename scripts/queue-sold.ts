/**
 * Sold-at-origin check over the approval queue (queued items, and draft finds
 * made from them). Read-only: asks each source the same way the Too Late check
 * does, but writes nothing, so nothing is marked sold or skipped.
 *
 *   tsx scripts/queue-sold.ts [--tsv out.tsv]
 */
import { linked } from "../src/lib/member-listings";
import { writeFileSync } from "node:fs";
import type { SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isCheckable, sourceVerdict } from "@/lib/ingest/check";

type Row = {
  kind: "queued" | "draft";
  id: string;
  sourceSite: SourceSite;
  url: string;
  externalId: string | null;
  title: string;
  price: number | null;
  location: string | null;
  images: string[];
  sourceImages: string[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const host = (u: string) => (URL.canParse(u) ? new URL(u).hostname.replace(/^www\./, "") : u);

async function main() {
  const args = process.argv.slice(2);
  const tsvAt = args.indexOf("--tsv");
  const tsv = tsvAt >= 0 ? args[tsvAt + 1] : null;

  const queued = await prisma.queueItem.findMany({ where: { status: "QUEUED" }, orderBy: { queuedAt: "asc" } });
  const drafts = await prisma.find.findMany({ where: { status: "DRAFT", queueItem: { isNot: null } } });
  const rows: Row[] = [
    ...queued.map((q) => ({
      kind: "queued" as const, id: q.id, sourceSite: q.source, url: q.url, externalId: q.externalId,
      title: q.title, price: q.priceUsd, location: q.location, images: q.imageUrl ? [q.imageUrl] : [],
      sourceImages: q.sourceImages,
    })),
    ...linked(drafts).map((f) => ({
      kind: "draft" as const, id: f.id, sourceSite: f.sourceSite, url: f.url, externalId: f.externalId,
      title: f.title, price: f.price, location: f.location, images: f.images, sourceImages: f.sourceImages,
    })),
  ];

  // Same-host requests are spaced out; shops answer 429 when asked too often.
  const lastAt = new Map<string, number>();
  const out: string[] = ["kind\tid\tsource\tstate\treason\ttitle\turl"];
  const tally: Record<string, number> = {};
  for (const r of rows) {
    let state: string, reason: string;
    if (!isCheckable(r)) {
      state = "skipped";
      reason = "not checkable";
    } else {
      const h = host(r.url);
      const wait = (lastAt.get(h) ?? 0) + 1500 - Date.now();
      if (wait > 0) await sleep(wait);
      const v = await sourceVerdict(r);
      lastAt.set(h, Date.now());
      state = v.state;
      reason = v.state === "gone" ? v.reason : v.state === "unknown" ? v.why : "";
      if (v.viaBrowser) reason = `${reason} (as Chrome)`.trim();
    }
    tally[state] = (tally[state] ?? 0) + 1;
    out.push([r.kind, r.id, r.sourceSite, state, reason, r.title, r.url].join("\t"));
    if (state === "gone") console.log(`SOLD/GONE  ${r.kind} ${r.title} — ${reason}\n           ${r.url}`);
  }
  console.log(`\n${rows.length} checked:`, tally);
  if (tsv) writeFileSync(tsv, out.join("\n") + "\n");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
