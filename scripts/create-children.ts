/**
 * Child categories under an existing parent, each with its own theme, from a
 * JSON file: { "parent": "WATCHES", "children": [{ "key", "slug", "label",
 * "theme", "keywords": [] }] }. Logged like staff edits; existing keys or
 * slugs are skipped. Then run scripts/refile-themed.ts to move items in.
 *
 * Usage: npx tsx scripts/create-children.ts file.json [--dry-run]
 */
import { readFileSync } from "node:fs";

type Child = { key: string; slug: string; label: string; theme: string; keywords: string[] };

async function main() {
  const spec = JSON.parse(readFileSync(process.argv[2], "utf8")) as { parent: string; children: Child[] };
  const dry = process.argv.includes("--dry-run");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes } = await import("../src/lib/themes-db");
  if (!(await prisma.category.findUnique({ where: { key: spec.parent } }))) throw new Error(`no category ${spec.parent}`);
  let order = 0;
  for (const c of spec.children) {
    order++;
    const theme = c.theme.toLowerCase();
    if (await prisma.category.findFirst({ where: { OR: [{ key: c.key }, { slug: c.slug }, { theme }] } })) {
      console.log(`  exists: ${c.key} / ${c.slug} / ${theme}`);
      continue;
    }
    if (await prisma.theme.findUnique({ where: { theme } })) {
      console.log(`  theme name taken: ${theme}`);
      continue;
    }
    console.log(`  ${dry ? "would create" : "created"}: ${spec.parent} > ${c.label} (${c.slug}) [${c.keywords.join(", ")}]`);
    if (dry) continue;
    await addThemes(prisma, [{ theme, keywords: c.keywords }], "staff");
    await prisma.$transaction([
      prisma.category.create({ data: { key: c.key, slug: c.slug, label: c.label, parentKey: spec.parent, theme, sortOrder: order, createdByName: "NotNew Staff" } }),
      prisma.categoryLog.create({
        data: { action: "CREATE", categoryKey: c.key, detail: { label: c.label, slug: c.slug, parentKey: spec.parent, theme, keywords: c.keywords }, actorName: "NotNew Staff" },
      }),
    ]);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
