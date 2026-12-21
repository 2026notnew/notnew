/**
 * Repair finds and queue items stored with a doubled URL
 * ("https://shop/products/https://shop/product/x/", src/lib/ingest/find-url.ts).
 *
 * Sets url and externalId to the inner URL (a find keeps the old one in
 * previousUrls). A find the listing check marked SOLD as NOT_FOUND at the doubled
 * URL goes back to AVAILABLE with a revision, so the next Too Late pass checks it
 * at its real address: the 404 was about the bad URL, not the listing. Finds
 * someone else changed since (availability not SOLD, or another reason) are left.
 * A queue item whose repaired key is already taken is left and listed.
 *
 * Dry run unless --apply.
 * Usage: node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/fix-doubled-urls.ts [--apply]
 */
import dotenv from "dotenv";
import { prisma } from "../src/lib/prisma";
import { snapshotOf } from "../src/lib/find-snapshot";
import { STAFF_DISPLAY_NAME } from "../src/lib/site";
import { externalIdFor, unwrapDoubledUrl } from "../src/lib/ingest/find-url";
dotenv.config({ path: ".env.local" });

const apply = process.argv.includes("--apply");
const EDITOR = `${STAFF_DISPLAY_NAME} (doubled URL repair)`;
const DOUBLED = [{ url: { contains: "/https:" } }, { url: { contains: "/http:" } }, { url: { contains: "/https%3A", mode: "insensitive" as const } }];

async function main() {
  const queue = (await prisma.queueItem.findMany({ where: { OR: DOUBLED }, select: { id: true, source: true, url: true, externalId: true } }))
    .map((q) => ({ ...q, fixed: unwrapDoubledUrl(q.url) }))
    .filter((q) => q.fixed !== q.url);
  const finds = (await prisma.find.findMany({ where: { OR: DOUBLED } }))
    .map((f) => ({ f, fixed: unwrapDoubledUrl(f.url) }))
    .filter((x) => x.fixed !== x.f.url);
  const wronglyGone = finds.filter(({ f }) => f.availability === "SOLD" && f.sourceGoneReason === "NOT_FOUND");

  const byHost = new Map<string, number>();
  for (const r of [...queue.map((q) => q.fixed), ...finds.map((x) => x.fixed)]) {
    const h = new URL(r).hostname;
    byHost.set(h, (byHost.get(h) ?? 0) + 1);
  }
  console.log(`Queue items to repair: ${queue.length}`);
  console.log(`Finds to repair: ${finds.length}, of which marked gone (NOT_FOUND) at the bad URL: ${wronglyGone.length}`);
  for (const [h, n] of byHost) console.log(`  ${h}: ${n}`);
  for (const q of queue.slice(0, 3)) console.log(`  e.g. ${q.url}\n    -> ${q.fixed}`);

  const taken: string[] = [];
  for (const q of queue) {
    const key = externalIdFor(new URL(q.fixed));
    const other = await prisma.queueItem.findUnique({ where: { source_externalId: { source: q.source, externalId: key } }, select: { id: true } });
    if (other && other.id !== q.id) {
      taken.push(`${q.id} (repaired key already on ${other.id})`);
      continue;
    }
    if (apply) await prisma.queueItem.update({ where: { id: q.id }, data: { url: q.fixed, externalId: key } });
  }
  if (taken.length) console.log(`Queue items left as they are, key taken: ${taken.length}\n  ${taken.join("\n  ")}`);

  if (!apply) {
    console.log("Dry run. Run with --apply to save.");
    return;
  }
  for (const { f, fixed } of finds) {
    const gone = f.availability === "SOLD" && f.sourceGoneReason === "NOT_FOUND";
    await prisma.$transaction([
      prisma.findRevision.create({ data: { findId: f.id, snapshot: snapshotOf(f), editorName: EDITOR } }),
      prisma.find.update({
        where: { id: f.id },
        data: {
          url: fixed,
          externalId: f.externalId && f.externalId === externalIdFor(new URL(f.url)) ? externalIdFor(new URL(fixed)) : f.externalId,
          previousUrls: { push: f.url },
          ...(gone ? { availability: "AVAILABLE" as const, sourceGoneAt: null, sourceGoneReason: null, sourceCheckedAt: null } : {}),
        },
      }),
    ]);
  }
  console.log(`Saved ${queue.length - taken.length} queue items and ${finds.length} finds (${wronglyGone.length} back to AVAILABLE).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
