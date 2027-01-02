/**
 * Photo copy: finds whose photos are only hotlinked from the seller's site (images[] empty,
 * sourceImages[] set) get their first photos copied into our own bucket.
 *
 *   tsx scripts/copy-photos.ts                    AUDIT (the default): counts by status and shop; writes nothing
 *   tsx scripts/copy-photos.ts --probe 300        audit plus a fetch test of a random sample of 300 finds
 *                                                 (does the shop still serve it, how big, is it a photo)
 *   tsx scripts/copy-photos.ts --apply            copies, writes the undo file
 *        --status APPROVED,PENDING,DRAFT          which finds (default APPROVED)
 *        --limit N                                at most N finds this run
 *        --max 3                                  photos per find
 *   tsx scripts/copy-photos.ts --undo FILE        puts images[]/sourceImages[] back as the apply run found them
 *                                                 (copied objects stay in the bucket; they are small and harmless)
 *
 * Runs wherever DATABASE_URL and AWS write access to the media bucket are set. To use Minimalist's
 * IP (shops block AWS's more), run it there through deploy/prod/with-live-db.sh --live (backup + tunnel).
 * One request a second per shop; failures are counted by reason, not retried.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@/lib/prisma";
import { copyExternalImage, copyFindPhotos, sniffImage } from "@/lib/s3";
import type { FindStatus } from "@prisma/client";

const HOME = process.env.HOME ?? ".";
const OUT = process.env.PHOTO_COPY_OUT ?? join(HOME, "notnew-server", "logs", "photo-copy");
const arg = (f: string) => {
  const i = process.argv.indexOf(f);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const has = (f: string) => process.argv.includes(f);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "(bad url)";
  }
};

const lastHit = new Map<string, number>();
async function politely(url: string) {
  const h = host(url);
  const wait = (lastHit.get(h) ?? 0) + 1000 - Date.now();
  lastHit.set(h, Math.max(Date.now(), (lastHit.get(h) ?? 0) + 1000));
  if (wait > 0) await sleep(wait);
}

const tally = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const top = (m: Map<string, number>, n = 15) =>
  [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`).join("\n");

const where = (statuses: FindStatus[]) => ({
  status: { in: statuses },
  images: { isEmpty: true },
  NOT: { sourceImages: { isEmpty: true } },
});

async function main() {
  const undoFile = arg("--undo");
  if (undoFile) {
    const { finds } = JSON.parse(readFileSync(undoFile, "utf8")) as { finds: { id: string; copied: string[]; sourceImages: string[] }[] };
    let back = 0;
    for (const f of finds) {
      const cur = await prisma.find.findUnique({ where: { id: f.id }, select: { images: true } });
      if (!cur || cur.images.join() !== f.copied.join()) continue; // edited since; leave it
      await prisma.find.update({ where: { id: f.id }, data: { images: [], sourceImages: f.sourceImages } });
      back++;
    }
    console.log(`Restored ${back} of ${finds.length} finds.`);
    return;
  }

  const statuses = (arg("--status") ?? "APPROVED").split(",") as FindStatus[];
  const apply = has("--apply");
  const max = Number(arg("--max") ?? 3);
  const limit = Number(arg("--limit") ?? 0) || undefined;

  // --- Audit: how many, where ---
  const byStatus = await prisma.find.groupBy({ by: ["status"], where: { images: { isEmpty: true }, NOT: { sourceImages: { isEmpty: true } } }, _count: true });
  console.log("Finds with only hotlinked photos, by status:");
  for (const r of byStatus) console.log(`  ${String(r._count).padStart(6)}  ${r.status}`);
  const all = await prisma.find.findMany({
    where: where(statuses),
    select: { id: true, title: true, sourceName: true, sourceSite: true, createdAt: true, sourceImages: true },
    orderBy: { createdAt: "desc" },
    ...(limit && apply ? { take: limit } : {}),
  });
  const shops = new Map<string, number>();
  const months = new Map<string, number>();
  let photos = 0;
  for (const f of all) {
    tally(shops, String(f.sourceName ?? f.sourceSite));
    tally(months, f.createdAt.toISOString().slice(0, 10));
    photos += Math.min(f.sourceImages.length, max);
  }
  console.log(`\nIn scope (${statuses.join(", ")}): ${all.length} finds, up to ${photos} photos to copy (max ${max} each).`);
  console.log(`By shop:\n${top(shops)}\nBy day added (newest):\n${[...months.entries()].slice(0, 10).map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`).join("\n")}`);

  // --- Probe a sample: does the shop still serve it, how big ---
  const probeN = Number(arg("--probe") ?? 0);
  if (probeN) {
    const sample = [...all].sort(() => Math.random() - 0.5).slice(0, probeN);
    const results = new Map<string, number>();
    let bytes = 0;
    let okCount = 0;
    for (const f of sample) {
      const url = f.sourceImages[0];
      await politely(url);
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36", Referer: new URL(url).origin + "/" },
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!res) { tally(results, "no answer / timeout"); continue; }
      if (!res.ok) { tally(results, `shop answered ${res.status}`); continue; }
      const b = new Uint8Array(await res.arrayBuffer());
      if (!sniffImage(b) || b.length < 1024) { tally(results, "not a photo"); continue; }
      tally(results, "ok");
      okCount++;
      bytes += b.length;
    }
    const avg = okCount ? bytes / okCount : 0;
    console.log(`\nProbe of ${sample.length} finds (first photo each):\n${top(results)}`);
    console.log(`Average photo ${(avg / 1024).toFixed(0)} KB. Copying all ${photos} photos ~ ${((avg * photos) / 1e9).toFixed(1)} GB in the bucket.`);
  }

  if (!apply) {
    console.log("\nAudit only: nothing written. Add --apply to copy.");
    return;
  }

  // --- Apply: copy, with an undo file written as we go ---
  mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const undoPath = join(OUT, `photo-copy-${stamp}.undo.json`);
  const done: { id: string; copied: string[]; sourceImages: string[] }[] = [];
  const reasons = new Map<string, number>();
  let failed = 0;
  let stored = 0;
  const save = () => writeFileSync(undoPath, JSON.stringify({ stamp, finds: done }));
  for (const f of all) {
    await politely(f.sourceImages[0]);
    const { copied, left } = await copyFindPhotos(f.sourceImages, max);
    if (!copied.length) {
      failed++;
      const r = await copyExternalImage(f.sourceImages[0]); // one more look to name the reason
      tally(reasons, "error" in r ? r.error : "ok on retry");
      continue;
    }
    const r = await prisma.find.updateMany({ where: { id: f.id, images: { isEmpty: true } }, data: { images: copied, sourceImages: left } });
    if (r.count) {
      done.push({ id: f.id, copied, sourceImages: f.sourceImages });
      stored += copied.length;
      if (done.length % 25 === 0) save();
    }
  }
  save();
  console.log(`\nCopied ${stored} photos onto ${done.length} finds; ${failed} finds could not be copied.`);
  if (failed) console.log(`Why:\n${top(reasons)}`);
  console.log(`Undo: tsx scripts/copy-photos.ts --undo ${undoPath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
