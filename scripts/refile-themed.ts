/**
 * Items move where the importer would now send them (routeToThemed): out of
 * Curiosities into the category their theme has, and out of a parent into the
 * themed child that matches (Watches > Rolex). Logged as MOVE_ITEMS.
 * Dry run unless --apply; --only KEY limits it to one category.
 *
 * Usage: npx tsx scripts/refile-themed.ts [--apply] [--only MAPS_GLOBES] [--from DESIGN]
 */
import { SUGGEST, routeToThemed } from "../src/lib/children";

async function main() {
  const apply = process.argv.includes("--apply");
  const oi = process.argv.indexOf("--only");
  const only = oi >= 0 ? process.argv[oi + 1] : null;
  const fi = process.argv.indexOf("--from");
  const fromKey = fi >= 0 ? process.argv[fi + 1] : null;
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const rules = await loadThemes(prisma, { fresh: true });
  const themed = await prisma.category.findMany({ where: { theme: { not: null } }, select: { key: true, theme: true, parentKey: true } });
  const parents = [...new Set(themed.map((c) => c.parentKey).filter((k): k is string => !!k))];
  const from = [...SUGGEST.moveFrom, ...parents, ...Object.keys(SUGGEST.crossRoutes ?? {})];
  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: { in: from }, status: { not: "REJECTED" } }, select: { id: true, title: true, theme: true, category: true } }),
    prisma.queueItem.findMany({ where: { category: { in: from }, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true, theme: true, category: true } }),
  ]);
  const moves = new Map<string, { f: typeof finds; q: typeof queue }>();
  const add = (kind: "f" | "q", x: (typeof finds)[number]) => {
    const to = routeToThemed(x.category, x, themed, rules);
    if (to === x.category || (only && to !== only) || (fromKey && x.category !== fromKey)) return;
    const m = moves.get(to) ?? { f: [], q: [] };
    m[kind].push(x);
    moves.set(to, m);
  };
  finds.forEach((x) => add("f", x));
  queue.forEach((x) => add("q", x));
  let total = 0;
  for (const [key, { f, q }] of moves) {
    const t = { key, theme: themed.find((c) => c.key === key)?.theme ?? null };
    total += f.length + q.length;
    console.log(`${t.key} (${t.theme}): ${f.length} finds, ${q.length} queue items`);
    for (const x of [...f, ...q]) console.log(`    [${x.category}] ${x.title.slice(0, 80)}`);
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
  if (apply) {
    const { assignModels } = await import("../src/lib/models-db");
    console.log(`models: ${await assignModels(prisma)} items changed`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
