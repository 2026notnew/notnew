/**
 * Gives theme-less subcategories a theme from config/child-themes.json, so the
 * importer routes items down into them. Dry run by default: lists the items
 * the new themes would move, judged with them overlaid in memory. --apply adds
 * the Theme rows (appended, so older themes keep first claim), sets
 * Category.theme and moves exactly those items (logged as MOVE_ITEMS). Moves
 * refile-themed would make anyway, without the new themes, are left out.
 * --undo reverses an --apply from its CategoryLog rows: items still where it
 * put them go back, then the themes come off and their Theme rows go.
 *
 * Usage: npx tsx scripts/theme-children.ts [--apply | --undo] [--only KEY]
 */
import { readFileSync } from "node:fs";
import { SUGGEST, routeToThemed, type ThemeRule } from "../src/lib/children";

type Spec = { theme: string; keywords: string[] };

async function main() {
  const apply = process.argv.includes("--apply");
  const oi = process.argv.indexOf("--only");
  const only = oi >= 0 ? process.argv[oi + 1] : null;
  const specs = Object.entries(JSON.parse(readFileSync("config/child-themes.json", "utf8")) as Record<string, Spec | string>)
    .filter((e): e is [string, Spec] => !e[0].startsWith("_"))
    .map(([key, s]) => ({ key, theme: s.theme.trim().toLowerCase(), keywords: s.keywords }));
  const { prisma } = await import("../src/lib/prisma");
  if (process.argv.includes("--undo")) return undo(prisma);
  const { loadThemes, addThemes } = await import("../src/lib/themes-db");
  const rules = await loadThemes(prisma, { fresh: true });
  const cats = await prisma.category.findMany({ select: { key: true, theme: true, parentKey: true } });

  const todo: typeof specs = [];
  for (const s of specs) {
    const c = cats.find((x) => x.key === s.key);
    if (!c) console.log(`  skip ${s.key}: no such category`);
    else if (c.theme) console.log(`  skip ${s.key}: already themed (${c.theme})`);
    else if (rules.some((r) => r.theme === s.theme)) console.log(`  skip ${s.key}: theme name "${s.theme}" already taken`);
    else if (cats.some((x) => x.theme === s.theme)) console.log(`  skip ${s.key}: another category has theme "${s.theme}"`);
    else todo.push(s);
  }
  console.log(`${todo.length} of ${specs.length} subcategories get a theme`);

  // What refile-themed would do once these are in, without writing anything.
  const allRules: ThemeRule[] = [...rules, ...todo.map((s) => ({ theme: s.theme, keywords: s.keywords }))];
  const themed = cats
    .map((c) => ({ ...c, theme: c.theme ?? todo.find((s) => s.key === c.key)?.theme ?? null }))
    .filter((c) => c.theme);
  const parents = [...new Set(themed.map((c) => c.parentKey).filter((k): k is string => !!k))];
  const from = [...SUGGEST.moveFrom, ...parents, ...Object.keys(SUGGEST.crossRoutes ?? {})];
  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: { in: from }, status: { not: "REJECTED" } }, select: { id: true, title: true, theme: true, category: true } }),
    prisma.queueItem.findMany({ where: { category: { in: from }, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true, theme: true, category: true } }),
  ]);
  const before = themed.filter((c) => !todo.some((s) => s.key === c.key));
  type Move = { kind: "find" | "queue"; id: string; category: string; line: string };
  const moves = new Map<string, Move[]>();
  for (const [kind, list] of [["find", finds], ["queue", queue]] as const) {
    for (const x of list) {
      const now = routeToThemed(x.category, x, before, rules);
      const to = routeToThemed(x.category, x, themed, allRules);
      if (to === now || (only && to !== only)) continue;
      const m = moves.get(to) ?? [];
      m.push({ kind, id: x.id, category: x.category, line: `${kind === "find" ? "F" : "Q"} [${x.category}${now !== x.category ? ` -> ${now}` : ""}] ${x.title.slice(0, 90)}` });
      moves.set(to, m);
    }
  }
  let total = 0;
  for (const [key, list] of [...moves].sort((a, b) => b[1].length - a[1].length)) {
    total += list.length;
    console.log(`\n${key}: ${list.length}`);
    for (const m of list) console.log(`    ${m.line}`);
  }
  if (!apply) {
    console.log(`\n${total} items would move that don't today (dry run)`);
    await prisma.$disconnect();
    return;
  }

  const added = await addThemes(prisma, todo, "staff");
  for (const s of todo.filter((t) => added.includes(t.theme))) {
    await prisma.category.update({ where: { key: s.key }, data: { theme: s.theme } });
    await prisma.categoryLog.create({
      data: { action: "SET_THEME", categoryKey: s.key, detail: { theme: s.theme, keywords: s.keywords, via: "theme-children" }, actorName: "NotNew Staff" },
    });
  }
  let moved = 0;
  for (const [key, list] of moves) {
    if (!list.length) continue;
    const ids = (k: string) => list.filter((m) => m.kind === k).map((m) => m.id);
    const data = { category: key, ...(key === "POSTERS" ? {} : { subcategories: [] as string[] }) };
    const [f, q] = await prisma.$transaction([
      prisma.find.updateMany({ where: { id: { in: ids("find") } }, data }),
      prisma.queueItem.updateMany({ where: { id: { in: ids("queue") } }, data }),
      prisma.categoryLog.create({
        data: { action: "MOVE_ITEMS", categoryKey: key, detail: { count: list.length, via: "theme-children", items: list.map(({ kind, id, category }) => ({ kind, id, category })) }, actorName: "NotNew Staff" },
      }),
    ]);
    moved += f.count + q.count;
  }
  console.log(`\nthemed ${added.length} subcategories, moved ${moved} items`);
  const { assignModels } = await import("../src/lib/models-db");
  console.log(`models: ${await assignModels(prisma)} items changed`);
  await prisma.$disconnect();
}

async function undo(prisma: (typeof import("../src/lib/prisma"))["prisma"]) {
  const logs = await prisma.categoryLog.findMany({ where: { detail: { path: ["via"], equals: "theme-children" } }, orderBy: { createdAt: "desc" } });
  let back = 0;
  for (const l of logs.filter((x) => x.action === "MOVE_ITEMS" && x.categoryKey)) {
    const items = (l.detail as { items: { kind: string; id: string; category: string }[] }).items;
    for (const it of items) {
      const where = { id: it.id, category: l.categoryKey! };
      const data = { category: it.category };
      const r = it.kind === "find" ? await prisma.find.updateMany({ where, data }) : await prisma.queueItem.updateMany({ where, data });
      back += r.count;
    }
  }
  const themes = logs.filter((x) => x.action === "SET_THEME" && x.categoryKey).map((l) => ({ key: l.categoryKey!, theme: (l.detail as { theme: string }).theme }));
  for (const t of themes) {
    await prisma.category.updateMany({ where: { key: t.key, theme: t.theme }, data: { theme: null } });
    await prisma.theme.deleteMany({ where: { theme: t.theme } });
  }
  await prisma.categoryLog.create({
    data: { action: "UNDO", categoryKey: themes[0]?.key ?? "CURIOSITIES", detail: { via: "theme-children undo", movedBack: back, themesRemoved: themes.map((t) => t.theme) }, actorName: "NotNew Staff" },
  });
  console.log(`moved ${back} items back, removed ${themes.length} themes`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
