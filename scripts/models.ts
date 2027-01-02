/**
 * Model chips inside maker categories (CategoryModel).
 *
 *   --add FILE   { "WATCHES_ROLEX": [{ "slug", "label", "keywords": [] }], ... }
 *                (existing slugs get their label and keywords replaced)
 *   --remove FILE  delete the chips FILE lists (undo of --add); follow with --assign
 *   --list       models per category with item counts
 *   --assign     recompute Find.model / QueueItem.model (run it after a config change; the importer and the Approve button only copy chips a find already carries, see docs/chip-upkeep.md)
 *
 * Usage: npx tsx scripts/models.ts --add models.json --assign --list
 */
import { readFileSync } from "node:fs";

async function main() {
  const arg = (f: string) => {
    const i = process.argv.indexOf(f);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const { prisma } = await import("../src/lib/prisma");
  const { assignModels } = await import("../src/lib/models-db");

  const file = arg("--add");
  if (file) {
    const spec = JSON.parse(readFileSync(file, "utf8")) as Record<string, { slug: string; label: string; keywords: string[]; group?: string }[]>;
    for (const [categoryKey, models] of Object.entries(spec)) {
      if (!(await prisma.category.findUnique({ where: { key: categoryKey } }))) {
        console.log(`  no category ${categoryKey}; skipped`);
        continue;
      }
      let position = 0;
      for (const m of models) {
        const keywords = [...new Set(m.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))];
        await prisma.categoryModel.upsert({
          where: { categoryKey_slug: { categoryKey, slug: m.slug } },
          create: { categoryKey, slug: m.slug, label: m.label, keywords, filterGroup: m.group ?? null, position: position++, source: "staff" },
          update: { label: m.label, keywords, filterGroup: m.group ?? null, position: position++ },
        });
      }
      console.log(`  ${categoryKey}: ${models.length} models`);
    }
  }
  const gone = arg("--remove");
  if (gone) {
    const spec = JSON.parse(readFileSync(gone, "utf8")) as Record<string, { slug: string }[]>;
    for (const [categoryKey, models] of Object.entries(spec)) {
      if (!Array.isArray(models)) continue;
      const { count } = await prisma.categoryModel.deleteMany({ where: { categoryKey, slug: { in: models.map((m) => m.slug) } } });
      console.log(`  ${categoryKey}: ${count} models removed`);
    }
  }
  if (process.argv.includes("--assign")) console.log(`models assigned; ${await assignModels(prisma)} items changed`);
  if (process.argv.includes("--list")) {
    const rows = await prisma.categoryModel.findMany({ orderBy: [{ categoryKey: "asc" }, { position: "asc" }] });
    const counts = await prisma.find.groupBy({ by: ["category", "model"], where: { status: "APPROVED", model: { not: null } }, _count: true });
    for (const r of rows) {
      const n = counts.find((c) => c.category === r.categoryKey && c.model === r.slug)?._count ?? 0;
      console.log(`${r.categoryKey.padEnd(18)} ${r.label.padEnd(20)} ${String(n).padStart(3)} live  [${r.keywords.join(", ")}]`);
    }
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
