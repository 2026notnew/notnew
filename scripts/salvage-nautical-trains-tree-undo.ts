/**
 * Undo scripts/salvage-nautical-trains-tree.ts: items in the new categories
 * go up to the nearest category that existed before (Home & Design, Boats &
 * Nautical, Toys & Games), cross-listings, follows and mutes on them are
 * dropped, the categories and their Theme rows are deleted (deepest first),
 * and Rail loses the "railroadiana" theme the script gave it. Logged in
 * CategoryLog as batch salvage-nautical-trains-2026-12-24-undo.
 *
 * Usage (from app/): node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/salvage-nautical-trains-tree-undo.ts [--apply]
 */
import { ACTOR, NODES, RAIL } from "./salvage-nautical-trains-tree";

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);
  const ours = new Set(NODES.map((n) => n.key));
  const parentOf = new Map(NODES.map((n) => [n.key, n.parentKey]));
  // The nearest ancestor the script did not create.
  const home = (key: string): string => {
    let k = key;
    while (ours.has(k)) k = parentOf.get(k)!;
    return k;
  };
  const present = await prisma.category.findMany({ where: { key: { in: [...ours] } }, select: { key: true } });
  const depth = (key: string): number => (ours.has(key) ? 1 + depth(parentOf.get(key)!) : 0);
  const keys = present.map((c) => c.key).sort((a, b) => depth(b) - depth(a));

  for (const key of keys) {
    const [finds, queue, saved, also] = await Promise.all([
      prisma.find.count({ where: { category: key } }),
      prisma.queueItem.count({ where: { category: key } }),
      prisma.savedSearch.count({ where: { category: key } }),
      prisma.findCategory.count({ where: { categoryKey: key } }),
    ]);
    say(`${key}: ${finds} finds, ${queue} queued, ${saved} saved searches -> ${home(key)}; ${also} cross-listings dropped; delete`);
  }
  const rail = await prisma.category.findUnique({ where: { key: RAIL.key }, select: { theme: true } });
  const untagRail = rail?.theme === RAIL.theme;
  if (untagRail) say(`${RAIL.key}: theme "${RAIL.theme}" removed`);
  const themes = [...NODES.map((n) => n.theme).filter((t) => t !== "architectural salvage"), RAIL.theme];
  say(`Theme rows deleted: ${themes.join(", ")} ("architectural salvage" predates this and stays)`);
  if (!apply) return prisma.$disconnect();

  await prisma.$transaction(async (tx) => {
    const log = (action: string, categoryKey: string, detail: object) =>
      tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail: { ...detail, batch: "salvage-nautical-trains-2026-12-24-undo" } } });
    for (const key of keys) {
      const to = home(key);
      const f = await tx.find.updateMany({ where: { category: key }, data: { category: to } });
      const q = await tx.queueItem.updateMany({ where: { category: key }, data: { category: to } });
      const s = await tx.savedSearch.updateMany({ where: { category: key }, data: { category: to } });
      await tx.findCategory.deleteMany({ where: { categoryKey: key } });
      await tx.favoriteCategory.deleteMany({ where: { categoryKey: key } });
      await tx.mutedCategory.deleteMany({ where: { categoryKey: key } });
      await tx.categoryRedirect.deleteMany({ where: { toKey: key } });
      await tx.category.delete({ where: { key } });
      await log("DELETE", key, { movedTo: to, finds: f.count, queue: q.count, savedSearches: s.count });
    }
    if (untagRail) {
      await tx.category.update({ where: { key: RAIL.key }, data: { theme: null } });
      await log("THEME", RAIL.key, { from: RAIL.theme, to: null });
    }
    // source "staff": the theme scout's own rows (source "claude") stay even if a name matches.
    await tx.theme.deleteMany({ where: { theme: { in: themes }, source: "staff" } });
  });
  await loadThemes(prisma, { fresh: true });
  say(`done: ${keys.length} categories removed`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
