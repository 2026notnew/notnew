/**
 * What config/moderation-rules.json would hit today, without changing anything:
 * every published (APPROVED) find and every QUEUED item, per rule. The session
 * is read-only (default_transaction_read_only=on) and the script stops if the
 * database doesn't confirm it.
 *
 * Usage: node ../deploy/with-env.mjs . npx tsx scripts/moderation-dryrun.ts [--list N]
 *   --list N  titles to print per rule for published finds (default: all)
 */
process.env.PGOPTIONS = `${process.env.PGOPTIONS ?? ""} -c default_transaction_read_only=on`.trim();

import { checkRule, imageKey, moderate, verdictFor, RULES, type ModerationVerdict } from "../src/lib/sourcing/moderate";

const listArg = process.argv.indexOf("--list");
const LIST = listArg > 0 ? Number(process.argv[listArg + 1]) : Infinity;

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const [{ ro }] = await prisma.$queryRaw<{ ro: string }[]>`select current_setting('default_transaction_read_only') as ro`;
  if (ro !== "on") throw new Error(`session is not read-only (${ro}); stopping`);

  const [finds, queued, imageCounts] = await Promise.all([
    prisma.find.findMany({
      where: { status: "APPROVED" },
      select: { id: true, title: true, url: true, sourceName: true, category: true, queueItem: { select: { imageUrl: true } } },
    }),
    prisma.queueItem.findMany({
      where: { status: "QUEUED" },
      select: { id: true, title: true, url: true, sourceName: true, category: true, imageUrl: true, sellerText: true },
    }),
    prisma.$queryRaw<{ k: string; n: bigint }[]>`
      select split_part(lower("imageUrl"), '?', 1) as k, count(*) as n from "QueueItem" group by 1 having count(*) >= 2`,
  ]);
  const uses = new Map(imageCounts.map((r) => [r.k, Number(r.n)]));
  const shared = checkRule("sharedImage");

  const judge = (it: { title: string; url: string; sourceName: string | null; category: string; imageUrl?: string | null; sellerText?: string | null }): ModerationVerdict | null => {
    const v = moderate({ title: it.title, url: it.url, shop: it.sourceName, category: it.category, imageUrl: it.imageUrl, sellerText: it.sellerText });
    if (v?.action === "block") return v;
    const n = uses.get(imageKey(it.imageUrl) ?? "") ?? 0;
    if (shared && n >= (shared.minShared ?? 3)) {
      const s = verdictFor(shared, `${n} listings`);
      if (s.action === "block" || !v) return s;
    }
    return v;
  };

  const live = new Map<string, { id: string; title: string; shop: string }[]>();
  const queue = new Map<string, number>();
  for (const f of finds) {
    const v = judge({ ...f, url: f.url ?? "", imageUrl: f.queueItem?.imageUrl });
    if (v) live.set(`${v.ruleId}|${v.action}|${v.name}`, [...(live.get(`${v.ruleId}|${v.action}|${v.name}`) ?? []), { id: f.id, title: f.title, shop: f.sourceName ?? "" }]);
  }
  for (const q of queued) {
    const v = judge(q);
    if (v) queue.set(`${v.ruleId}|${v.action}|${v.name}`, (queue.get(`${v.ruleId}|${v.action}|${v.name}`) ?? 0) + 1);
  }

  const keys = [...new Set([...live.keys(), ...queue.keys()])].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  console.log(`Moderation dry run ${new Date().toISOString()} (read-only)`);
  console.log(`Rules: ${RULES.length} entries · published finds checked: ${finds.length} · queued items checked: ${queued.length}\n`);
  console.log("rule\taction\tpublished\tqueued\tname");
  for (const k of keys) {
    const [id, action, name] = k.split("|");
    console.log(`${id}\t${action}\t${live.get(k)?.length ?? 0}\t${queue.get(k) ?? 0}\t${name}`);
  }
  console.log("\nPublished finds each rule would take down (block) or flag (review):");
  for (const k of keys) {
    const rows = live.get(k);
    if (!rows?.length) continue;
    const [id, action, name] = k.split("|");
    console.log(`\n${id} ${action} · ${name} · ${rows.length}`);
    for (const r of rows.slice(0, LIST)) console.log(`  ${r.id}\t${r.shop}\t${r.title}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
