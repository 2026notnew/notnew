/**
 * Print a few live finds' URLs per shop host, for looking at a shop's pages
 * before writing a HOST_CHECKS rule. Read-only.
 *
 *   tsx scripts/host-urls.ts [--n 3] host1 host2 ...
 */
import { prisma } from "@/lib/prisma";

const args = process.argv.slice(2);
const nAt = args.indexOf("--n");
const n = nAt >= 0 ? Number(args.splice(nAt, 2)[1]) : 3;

async function main() {
  for (const host of args) {
    const finds = await prisma.find.findMany({
      where: {
        availability: "AVAILABLE",
        status: { in: ["APPROVED", "PENDING"] },
        url: { contains: `//${host}/` },
      },
      select: { url: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const www = await prisma.find.findMany({
      where: {
        availability: "AVAILABLE",
        status: { in: ["APPROVED", "PENDING"] },
        url: { contains: `//www.${host}/` },
      },
      select: { url: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const all = [...finds, ...www];
    console.log(`${host} (${all.length} live)`);
    for (const f of all.slice(0, n)) console.log(`  ${f.url}`);
  }
  await prisma.$disconnect();
}

main();
