/**
 * One-off (2026-12-17): collector-niche categories (tiki, atomic age, knives,
 * shaving at top level; cast iron, barware, fishing, bike components, RPG,
 * calculators as children). Same path as create-children, but top-level allowed.
 *
 * Usage: npx tsx scripts/create-niche-cats.ts file.json [--dry-run]
 */
import { readFileSync } from "node:fs";

type Spec = { key: string; slug: string; label: string; parent: string | null; theme: string; keywords: string[]; childAxis?: string };

async function main() {
  const specs = JSON.parse(readFileSync(process.argv[2], "utf8")) as Spec[];
  const dry = process.argv.includes("--dry-run");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes } = await import("../src/lib/themes-db");
  for (const c of specs) {
    const theme = c.theme.toLowerCase();
    if (c.parent && !(await prisma.category.findUnique({ where: { key: c.parent } }))) throw new Error(`no category ${c.parent}`);
    if (await prisma.category.findFirst({ where: { OR: [{ key: c.key }, { slug: c.slug }, { theme }] } })) {
      console.log(`  exists: ${c.key}`);
      continue;
    }
    if (await prisma.theme.findUnique({ where: { theme } })) {
      console.log(`  theme name taken: ${theme}`);
      continue;
    }
    console.log(`  ${dry ? "would create" : "created"}: ${c.parent ?? "(top)"} > ${c.label} (${c.slug})`);
    if (dry) continue;
    await addThemes(prisma, [{ theme, keywords: c.keywords }], "staff");
    const order = c.parent ? (await prisma.category.count({ where: { parentKey: c.parent } })) + 1 : 0;
    await prisma.$transaction([
      prisma.category.create({ data: { key: c.key, slug: c.slug, label: c.label, parentKey: c.parent, theme, sortOrder: order, childAxis: c.childAxis ?? null, createdByName: "NotNew Staff" } }),
      prisma.categoryLog.create({
        data: { action: "CREATE", categoryKey: c.key, detail: { label: c.label, slug: c.slug, parentKey: c.parent, theme, keywords: c.keywords }, actorName: "NotNew Staff" },
      }),
    ]);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
export {};
