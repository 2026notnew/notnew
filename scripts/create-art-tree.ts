/**
 * One-off (Chris, 2026-12-13): Art as a top-level category with children by
 * medium, plus Japanese Art (from the open suggestion) under it. Logged like
 * staff edits. Safe to re-run: existing keys are left alone.
 */
async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const nodes = [
    { key: "ART", slug: "art", label: "Art", parentKey: null, theme: null, sortOrder: 0, blurb: "Paintings, prints, drawings and sculpture." },
    { key: "ART_PAINTINGS", slug: "paintings", label: "Paintings", parentKey: "ART", theme: null, sortOrder: 1, blurb: "" },
    { key: "ART_PRINTS", slug: "prints", label: "Prints", parentKey: "ART", theme: null, sortOrder: 2, blurb: "" },
    { key: "ART_DRAWINGS", slug: "drawings", label: "Drawings", parentKey: "ART", theme: null, sortOrder: 3, blurb: "" },
    { key: "ART_SCULPTURE", slug: "sculpture", label: "Sculpture", parentKey: "ART", theme: null, sortOrder: 4, blurb: "" },
    { key: "ART_JAPANESE", slug: "japanese-art", label: "Japanese Art", parentKey: "ART", theme: "japanese art", sortOrder: 5, blurb: "Woodblock prints, kimono, lacquer, ceramics and armour." },
  ];
  for (const n of nodes) {
    if (await prisma.category.findFirst({ where: { OR: [{ key: n.key }, { slug: n.slug }] } })) {
      console.log(`  exists: ${n.key}`);
      continue;
    }
    await prisma.$transaction([
      prisma.category.create({ data: { ...n, createdByName: "NotNew Staff" } }),
      prisma.categoryLog.create({
        data: { action: "CREATE", categoryKey: n.key, detail: { label: n.label, slug: n.slug, parentKey: n.parentKey, theme: n.theme, why: "Art tree by medium (Chris)" }, actorName: "NotNew Staff" },
      }),
    ]);
    console.log(`  created: ${n.key}${n.parentKey ? ` under ${n.parentKey}` : ""}`);
  }
  const s = await prisma.categorySuggestion.findUnique({ where: { theme: "japanese art" } });
  if (s?.status === "OPEN") {
    await prisma.categorySuggestion.update({
      where: { theme: "japanese art" },
      data: { status: "CREATED", decidedAt: new Date(), decidedByName: "NotNew Staff", categoryKey: "ART_JAPANESE" },
    });
    console.log("  japanese art suggestion -> ART_JAPANESE");
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export {};
