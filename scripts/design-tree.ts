/**
 * One-off (2026-12-14): Design's object categories with routing themes, in
 * match order (Lighting before Furniture so "table lamp" is a lamp). Creates
 * missing children, gives each a theme, logs CREATE / SET_THEME.
 *
 * Usage: npx tsx scripts/design-tree.ts [--apply]
 */
const SPEC = [
  { key: "LIGHTING", slug: "lighting", label: "Lighting", theme: "design lighting", keywords: ["lamp", "lamps", "pendant", "pendants", "chandelier", "chandeliers", "sconce", "sconces", "floor lamp", "table lamp", "wall lamp", "ceiling light", "light fixture", "lantern"] },
  { key: "FURNITURE", slug: "furniture", label: "Furniture", theme: "design furniture", keywords: ["chair", "chairs", "armchair", "armchairs", "lounge chair", "sofa", "sofas", "settee", "daybed", "table", "tables", "desk", "sideboard", "credenza", "cabinet", "bookcase", "shelving", "shelf", "stool", "stools", "bench", "dresser", "chest of drawers", "bed", "headboard", "ottoman", "screen", "room divider", "trolley", "bar cart", "mirror"] },
  { key: "DESIGN_GLASS", slug: "glass", label: "Glass", theme: "design glass", keywords: ["glass vase", "art glass", "murano", "venini", "seguso", "orrefors", "kosta", "holmegaard", "iittala", "nuutajarvi", "riihimaki", "blown glass", "glass bowl", "glass sculpture", "lalique", "daum"] },
  { key: "DESIGN_TABLEWARE", slug: "tableware-barware", label: "Tableware & Barware", theme: "design tableware", keywords: ["ice bucket", "cocktail shaker", "decanter", "carafe", "tray", "flatware", "cutlery", "teapot", "coffee pot", "coffee set", "tea set", "dinner set", "serving bowl", "compote", "tumblers", "glasses", "cups", "salt and pepper", "toothpick holder", "candle dish"] },
  { key: "DESIGN_TEXTILES", slug: "textiles-rugs", label: "Textiles & Rugs", theme: "design textiles", keywords: ["rug", "rugs", "carpet", "kilim", "tapestry", "textile", "fabric", "throw", "blanket", "wall hanging"] },
  { key: "DESIGN_OBJECTS", slug: "objects", label: "Objects", theme: "design objects", keywords: ["ashtray", "candleholder", "candle holder", "candlesticks", "bookends", "vase", "bowl", "sculpture", "figurine", "clock", "desk accessory", "paperweight", "planter", "magazine rack", "coat rack"] },
];

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes, loadThemes } = await import("../src/lib/themes-db");
  const sortOrder = 10;
  for (const [i, c] of SPEC.entries()) {
    const have = await prisma.category.findUnique({ where: { key: c.key } });
    console.log(`${have ? "has" : "new"}  DESIGN > ${c.label}  theme "${c.theme}" (${c.keywords.length} words)`);
    if (!apply) continue;
    await addThemes(prisma, [{ theme: c.theme, keywords: c.keywords }], "staff");
    if (!have) {
      await prisma.category.create({ data: { key: c.key, slug: c.slug, label: c.label, parentKey: "DESIGN", theme: c.theme, sortOrder: sortOrder + i, createdByName: "NotNew Staff" } });
      await prisma.categoryLog.create({ data: { action: "CREATE", categoryKey: c.key, actorName: "NotNew Staff", detail: { label: c.label, slug: c.slug, parentKey: "DESIGN", theme: c.theme } } });
    } else {
      await prisma.category.update({ where: { key: c.key }, data: { theme: c.theme, sortOrder: sortOrder + i } });
      await prisma.categoryLog.create({ data: { action: "SET_THEME", categoryKey: c.key, actorName: "NotNew Staff", detail: { theme: c.theme, was: have.theme } } });
    }
  }
  // Match order: these themes go to the front, in SPEC order, so Lighting claims "table lamp" before Furniture sees "table".
  if (apply) {
    const all = await prisma.theme.findMany({ orderBy: { position: "asc" } });
    const mine = SPEC.map((c) => c.theme);
    const order = [...mine, ...all.map((t) => t.theme).filter((t) => !mine.includes(t))];
    for (const [pos, theme] of order.entries()) await prisma.theme.update({ where: { theme }, data: { position: 100_000 + pos } });
    for (const [pos, theme] of order.entries()) await prisma.theme.update({ where: { theme }, data: { position: pos } });
    await loadThemes(prisma, { fresh: true });
  }
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export {};
