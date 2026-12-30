/**
 * How many first replies the truth checks throw away, strict vs. with sentence repair.
 * One model call per item, nothing written. Usage: tsx scripts/describe-rejections.ts [--n 80]
 */
import Anthropic from "@anthropic-ai/sdk";

async function main() {
  const i = process.argv.indexOf("--n");
  const n = i >= 0 ? Number(process.argv[i + 1]) : 80;
  const { prisma } = await import("../src/lib/prisma");
  const d = await import("../src/lib/sourcing/describe");
  const v = await import("../src/lib/sourcing/voices");
  const items = await prisma.queueItem.findMany({
    where: { status: "QUEUED" },
    orderBy: { queuedAt: "desc" },
    take: n,
    include: { categoryRef: { select: { label: true } } },
  });
  const client = new Anthropic({ timeout: 90_000, maxRetries: 2 });
  const tally = { n: 0, strictOk: 0, repairOk: 0, reasons: {} as Record<string, number> };
  let k = 0;
  const worker = async () => {
    for (let j = k++; j < items.length; j = k++) {
      const q = items[j];
      const facts = d.queueFacts(q);
      const voice = v.VOICES[j % v.VOICES.length];
      const p = v.buildPrompt(facts, voice);
      const content = q.imageUrl ? [{ type: "image" as const, source: { type: "url" as const, url: q.imageUrl } }, { type: "text" as const, text: p.text }] : p.text;
      const res = await client.messages
        .create({ model: process.env.DESCRIPTION_MODEL || "claude-haiku-5-5", max_tokens: 4000, system: [{ type: "text", text: p.fixed }, { type: "text", text: p.voice }], messages: [{ role: "user", content }] })
        .catch(() => null);
      if (!res) continue;
      const err = console.error;
      let why = "";
      console.error = (m: string) => { why = String(m).replace(/\(.*$/, "").slice(0, 45); };
      const strict = d.checkReply(res as Parameters<typeof d.checkReply>[0], facts, 900, false);
      const rep = d.checkReply(res as Parameters<typeof d.checkReply>[0], facts, 900, true);
      console.error = err;
      tally.n++;
      if ("text" in strict) tally.strictOk++;
      else tally.reasons[why] = (tally.reasons[why] ?? 0) + 1;
      if ("text" in rep) tally.repairOk++;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(JSON.stringify(tally, null, 1));
  await prisma.$disconnect();
}
main();
