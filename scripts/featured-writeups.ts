/**
 * For the (not yet scheduled) Claude job that writes long featured
 * descriptions by reading each listing page, instead of the site's writer.
 *
 *   --list FILE    featured finds still under FEATURED_MIN_WORDS, as JSON
 *   --apply FILE   [{ "id", "description" }] -> saved, old text kept as a revision
 *
 * Usage: npx tsx scripts/featured-writeups.ts --list out.json | --apply in.json [--dry-run]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cleanDescription, wordCount, FEATURED_MIN_WORDS } from "../src/lib/sourcing/voices";
import { snapshotOf } from "../src/lib/find-snapshot";

async function main() {
  const arg = (flag: string) => {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const listTo = arg("--list");
  const applyFrom = arg("--apply");
  const dryRun = process.argv.includes("--dry-run");
  if (!listTo && !applyFrom) throw new Error("give --list FILE or --apply FILE");
  const { prisma } = await import("../src/lib/prisma");

  if (listTo) {
    const finds = await prisma.find.findMany({
      where: { featured: true, status: "APPROVED" },
      include: { categoryRef: { select: { label: true } } },
    });
    const todo = finds
      .filter((f) => wordCount(f.description) < FEATURED_MIN_WORDS)
      .map((f) => ({
        id: f.id,
        title: f.title,
        url: f.url,
        category: f.categoryRef.label,
        era: f.eraTag,
        price: f.priceAmount != null ? `${f.priceAmount} ${f.priceCurrency ?? "USD"}` : f.price != null ? `${f.price} USD` : null,
        location: f.location,
        voice: f.voice,
        current: f.description,
      }));
    writeFileSync(listTo, JSON.stringify(todo, null, 2));
    console.log(`featured ${finds.length}; need a write-up ${todo.length} -> ${listTo}`);
  }

  if (applyFrom) {
    const rows = JSON.parse(readFileSync(applyFrom, "utf8")) as { id?: unknown; description?: unknown }[];
    let saved = 0;
    for (const r of rows) {
      const id = typeof r.id === "string" ? r.id : "";
      const text = typeof r.description === "string" ? cleanDescription(r.description, 2400) : "";
      const find = id ? await prisma.find.findUnique({ where: { id } }) : null;
      if (!find || !find.featured) {
        console.log(`  skip ${id}: not a featured find`);
        continue;
      }
      if (wordCount(text) < 100) {
        console.log(`  skip ${id}: only ${wordCount(text)} words`);
        continue;
      }
      saved++;
      if (dryRun) continue;
      await prisma.$transaction([
        prisma.findRevision.create({ data: { findId: id, snapshot: snapshotOf(find), editorName: "featured write-up (nightly)" } }),
        prisma.find.update({ where: { id }, data: { description: text } }),
      ]);
    }
    console.log(`write-ups saved ${saved} of ${rows.length}${dryRun ? " (dry run)" : ""}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
