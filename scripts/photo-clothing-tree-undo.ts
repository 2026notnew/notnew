/**
 * Undo scripts/photo-clothing-tree.ts: items in the new categories move to
 * the nearest ancestor that predates it, cross-listings, favorites, mutes and
 * redirects pointing at them are dropped, the categories are deleted deepest
 * first, Rings goes back under Jewelry, Dresses & Suits loses its theme, and
 * the script's staff Theme rows are deleted ("vintage luggage" predates it
 * and stays). Logged to CategoryLog as batch photo-clothing-2026-12-25-undo.
 *
 * Usage (from app/): node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/photo-clothing-tree-undo.ts [--apply]
 */
import { ACTOR, BATCH, EXISTING, KEEP_THEMES, MOVES, NODES } from "./photo-clothing-tree";

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);
  const ours = new Set(NODES.filter((n) => !EXISTING.has(n.key)).map((n) => n.key));
  const parentOf = new Map(NODES.map((n) => [n.key, n.parentKey]));
  // The nearest ancestor the script did not create.
  const home = (key: string): string => {
    let k = key;
    while (ours.has(k)) k = parentOf.get(k)!;
    return k;
  };
  const depth = (key: string): number => (ours.has(key) ? 1 + depth(parentOf.get(key)!) : 0);

  // Rings first: it sits under Fine, which is deleted below.
  const rows = await prisma.category.findMany({ where: { key: { in: [...ours, ...EXISTING, ...MOVES.map((m) => m.key)] } }, select: { key: true, parentKey: true, theme: true } });
  const moves = MOVES.filter((m) => rows.find((r) => r.key === m.key)?.parentKey === m.to);
  for (const m of moves) say(`${m.key}: back from ${m.to} to ${m.from}`);
  const untheme = NODES.filter((n) => EXISTING.has(n.key) && rows.find((r) => r.key === n.key)?.theme === n.theme);
  for (const n of untheme) say(`${n.key}: theme "${n.theme}" removed`);

  const keys = rows.filter((r) => ours.has(r.key)).map((r) => r.key).sort((a, b) => depth(b) - depth(a));
  for (const key of keys) {
    const [finds, queue, saved, also] = await Promise.all([
      prisma.find.count({ where: { category: key } }),
      prisma.queueItem.count({ where: { category: key } }),
      prisma.savedSearch.count({ where: { category: key } }),
      prisma.findCategory.count({ where: { categoryKey: key } }),
    ]);
    say(`${key}: ${finds} finds, ${queue} queued, ${saved} saved searches -> ${home(key)}; ${also} cross-listings dropped; delete`);
  }
  const themes = NODES.map((n) => n.theme).filter((t) => !KEEP_THEMES.has(t));
  say(`Theme rows deleted: ${themes.join(", ")} (${[...KEEP_THEMES].join(", ")} predates this and stays)`);
  if (!apply) return prisma.$disconnect();

  await prisma.$transaction(async (tx) => {
    const log = (action: string, categoryKey: string, detail: object) =>
      tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail: { ...detail, batch: `${BATCH}-undo` } } });
    for (const m of moves) {
      await tx.category.update({ where: { key: m.key }, data: { parentKey: m.from } });
      await log("NEST", m.key, { from: m.to, to: m.from });
    }
    for (const n of untheme) {
      await tx.category.update({ where: { key: n.key }, data: { theme: null } });
      await log("SET_THEME", n.key, { from: n.theme, to: null });
    }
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
    // source "staff": the theme scout's own rows (source "claude") stay even if a name matches.
    await tx.theme.deleteMany({ where: { theme: { in: themes }, source: "staff" } });
  });
  await loadThemes(prisma, { fresh: true });
  say(`done: ${keys.length} categories removed, ${moves.length} moved back, ${untheme.length} unthemed`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
