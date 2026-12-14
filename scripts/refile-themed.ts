/**
 * Curiosities items whose theme now has a category of its own (Category.theme)
 * move into it, as the importer does for new finds. Logged as MOVE_ITEMS.
 * Dry run unless --apply; --only KEY limits it to one category.
 *
 * Usage: npx tsx scripts/refile-themed.ts [--apply] [--only MAPS_GLOBES]
 */
import { SUGGEST, themeOf } from "../src/lib/children";

async function main() {
  const apply = process.argv.includes("--apply");
  const oi = process.argv.indexOf("--only");
  const only = oi >= 0 ? process.argv[oi + 1] : null;
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const rules = await loadThemes(prisma, { fresh: true });
  const targets = (await prisma.category.findMany({ where: { theme: { not: null } }, select: { key: true, theme: true } })).filter(
    (c) => !only || c.key === only,
  );
  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: { in: SUGGEST.moveFrom }, status: { not: "REJECTED" } }, select: { id: true, title: true, theme: true, category: true } }),
    prisma.queueItem.findMany({ where: { category: { in: SUGGEST.moveFrom }, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true, theme: true, category: true } }),
  ]);
  let total = 0;
  for (const t of targets) {
    const f = finds.filter((x) => themeOf(x, rules) === t.theme);
    const q = queue.filter((x) => themeOf(x, rules) === t.theme);
    if (!f.length && !q.length) continue;
    total += f.length + q.length;
    console.log(`${t.key} (${t.theme}): ${f.length} finds, ${q.length} queue items`);
    for (const x of [...f, ...q]) console.log(`    ${x.title.slice(0, 80)}`);
    if (!apply) continue;
    const items = [...f.map((x) => ({ kind: "find", id: x.id, category: x.category })), ...q.map((x) => ({ kind: "queue", id: x.id, category: x.category }))];
    const data = { category: t.key, ...(t.key === "POSTERS" ? {} : { subcategories: [] as string[] }) };
    await prisma.$transaction([
      prisma.find.updateMany({ where: { id: { in: f.map((x) => x.id) } }, data }),
      prisma.queueItem.updateMany({ where: { id: { in: q.map((x) => x.id) } }, data }),
      prisma.categoryLog.create({
        data: { action: "MOVE_ITEMS", categoryKey: t.key, detail: { count: items.length, via: "theme refile", theme: t.theme, items }, actorName: "NotNew Staff" },
      }),
    ]);
  }
  console.log(`${total} items${apply ? " moved" : " would move (dry run)"}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
