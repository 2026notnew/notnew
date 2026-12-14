/**
 * One-off (2026-12-14): Mid-Century Modern stops being a category and becomes
 * the Mid-Century style chip across Design. Its items, saved searches and
 * favourites move to Design (re-sorted by object type afterwards with
 * refile-themed --from DESIGN); the old URLs redirect to /categories/design?style=mid-century.
 */
async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const KEY = "MID_CENTURY_MODERN";
  const c = await prisma.category.findUnique({ where: { key: KEY } });
  if (!c) return console.log("already retired");
  await prisma.$transaction(async (tx) => {
    const f = await tx.find.updateMany({ where: { category: KEY }, data: { category: "DESIGN" } });
    const q = await tx.queueItem.updateMany({ where: { category: KEY }, data: { category: "DESIGN" } });
    const s = await tx.savedSearch.updateMany({ where: { category: KEY }, data: { category: "DESIGN" } });
    const favs = await tx.favoriteCategory.findMany({ where: { categoryKey: KEY } });
    for (const fv of favs) {
      await tx.favoriteCategory.upsert({
        where: { userId_categoryKey: { userId: fv.userId, categoryKey: "DESIGN" } },
        create: { userId: fv.userId, categoryKey: "DESIGN" },
        update: {},
      });
    }
    await tx.favoriteCategory.deleteMany({ where: { categoryKey: KEY } });
    await tx.category.updateMany({ where: { parentKey: KEY }, data: { parentKey: "DESIGN" } });
    await tx.category.delete({ where: { key: KEY } });
    await tx.categoryLog.create({
      data: { action: "RETIRE", categoryKey: KEY, actorName: "NotNew Staff", detail: { into: "DESIGN", style: "mid-century", finds: f.count, queue: q.count, savedSearches: s.count, favorites: favs.length } },
    });
    console.log(`retired: ${f.count} finds, ${q.count} queue items, ${s.count} saved searches, ${favs.length} favourites moved to Design`);
  });
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
export {};
