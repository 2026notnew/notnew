/**
 * Which items a theme would claim, by category. Usage: npx tsx scripts/theme-members.ts "japanese art" [CATEGORY]
 */
import { themeOf } from "../src/lib/children";

async function main() {
  const [theme, category] = process.argv.slice(2);
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  await loadThemes(prisma, { fresh: true });
  const finds = await prisma.find.findMany({ where: { status: { not: "REJECTED" }, ...(category ? { category } : {}) }, select: { category: true, title: true, theme: true } });
  const queue = await prisma.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] }, ...(category ? { category } : {}) }, select: { category: true, title: true, theme: true } });
  for (const it of [...finds, ...queue]) if (themeOf(it) === theme) console.log(`${it.category}\t${it.title.slice(0, 80)}`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
