/**
 * Which unthemed Curiosities items a proposed themes file would claim, title by title.
 * Usage: npx tsx scripts/theme-preview.ts proposed.json
 */
import { readFileSync } from "node:fs";
import { SUGGEST, themeOf, type ThemeRule } from "../src/lib/children";

async function main() {
  const proposed = JSON.parse(readFileSync(process.argv[2], "utf8")) as ThemeRule[];
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const rules = await loadThemes(prisma, { fresh: true });
  const items = [
    ...(await prisma.find.findMany({ where: { category: { in: SUGGEST.moveFrom }, status: { not: "REJECTED" } }, select: { title: true, theme: true } })),
    ...(await prisma.queueItem.findMany({ where: { category: { in: SUGGEST.moveFrom }, status: { in: ["POOL", "QUEUED"] } }, select: { title: true, theme: true } })),
  ].filter((it) => !themeOf(it, rules));
  for (const r of proposed) {
    console.log(`${r.theme}:`);
    for (const it of items) if (themeOf({ title: it.title }, [r])) console.log(`    ${it.title.slice(0, 90)}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
