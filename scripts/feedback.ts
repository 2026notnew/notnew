/**
 * Claude's side of the site feedback queue. Staff approve or deny suggestions
 * at /admin/feedback; this lists the approved ones and marks them done.
 *
 *   tsx scripts/feedback.ts list                 approved suggestions as JSON, oldest first
 *   tsx scripts/feedback.ts done <id> "<note>"   mark one done; the note says what changed (PR link etc.)
 *
 * Run it as: node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/feedback.ts list
 */
import { prisma } from "@/lib/prisma";
import { approvedFeedback } from "@/lib/feedback-db";

async function main() {
  const [cmd, id, ...rest] = process.argv.slice(2);
  if (cmd === "list") {
    console.log(JSON.stringify(await approvedFeedback(), null, 2));
    return;
  }
  if (cmd === "done" && id) {
    const note = rest.join(" ").trim();
    if (!note) throw new Error("done needs a note saying what was changed");
    const row = await prisma.feedback.findUnique({ where: { id }, select: { status: true, note: true } });
    if (!row) throw new Error(`no feedback ${id}`);
    if (row.status !== "APPROVED") throw new Error(`feedback ${id} is ${row.status}, not APPROVED`);
    // Chris's approve note stays above Claude's so the row reads as request, then result.
    const merged = [row.note, `Done: ${note}`].filter(Boolean).join("\n");
    await prisma.feedback.update({ where: { id }, data: { status: "DONE", doneAt: new Date(), note: merged.slice(0, 4000) } });
    console.log(`marked ${id} done`);
    return;
  }
  console.error('usage: feedback.ts list | done <id> "<note>"');
  process.exitCode = 2;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
