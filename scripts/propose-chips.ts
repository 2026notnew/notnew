/**
 * Suggests new model chips from names that keep turning up in titles.
 *
 *   npx tsx scripts/propose-chips.ts [CATEGORY_KEY ...]   (default: every category that has chips)
 *
 * Reads only. For each category it takes the live finds and queued items, drops every name an existing
 * chip already matches, and lists capitalised names (2-3 words, or a catalog-style " - Name - " segment)
 * that appear in at least MIN titles, with a count and one example. Chris (or the night run) turns the
 * good ones into entries in config/*-models.json and runs scripts/models.ts --add --assign.
 * Nothing here writes to the database.
 */
const MIN = Number(process.env.MIN ?? 2);
const STOP = new Set(
  "the and of for with from by at in on to a an poster posters handbill handbills postcard original vintage signed near mint minus excellent very good cgc graded gem concert festival auction art music jazz first second third band new year years years' years’ edition print lithograph framed rare color colour size condition artist date dates venue venues presents live tour".split(" "),
);

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { loadModels } = await import("../src/lib/models-db");
  const { modelsOf } = await import("../src/lib/models");
  const { words } = await import("../src/lib/posters");
  const rules = await loadModels(prisma, { fresh: true });
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set(rules.map((r) => r.categoryKey))];

  for (const key of keys) {
    const [finds, queued] = await Promise.all([
      prisma.find.findMany({ where: { category: key, status: "APPROVED" }, select: { title: true } }),
      prisma.queueItem.findMany({ where: { category: key, status: { in: ["POOL", "QUEUED"] } }, select: { title: true } }),
    ]);
    const known = rules.filter((r) => r.categoryKey === key).flatMap((r) => r.keywords.map((k) => words(k.replace(/\*$/, "")).trim()));
    const seen = new Map<string, { n: number; live: number; example: string }>();
    const add = (title: string, live: boolean) => {
      const line = title.split("\n")[0];
      const names = new Set<string>();
      for (const seg of line.split(/\s+[-–—]\s+|,|\/|\bby\b|\(|\)/i)) {
        const toks = seg.trim().split(/\s+/).filter(Boolean);
        for (let i = 0; i < toks.length; i++)
          for (const len of [2, 3]) {
            const g = toks.slice(i, i + len);
            if (g.length < len) continue;
            if (!g.every((t) => /^[A-ZÀ-Ý][\p{L}.'’]+$/u.test(t) && !STOP.has(t.toLowerCase()))) continue;
            names.add(g.join(" "));
          }
      }
      for (const name of names) {
        const w = words(name).trim();
        if (known.some((k) => w.includes(k) || k.includes(w))) continue;
        const cur = seen.get(name) ?? { n: 0, live: 0, example: line.slice(0, 90) };
        cur.n++;
        if (live) cur.live++;
        seen.set(name, cur);
      }
    };
    finds.forEach((f) => add(f.title, true));
    queued.forEach((q) => add(q.title, false));
    // A 3-word name hides its 2-word parts: keep the longest.
    const rows = [...seen].filter(([, v]) => v.n >= MIN).sort((a, b) => b[1].n - a[1].n || b[0].length - a[0].length);
    const kept = rows.filter(([name, v]) => !rows.some(([o, ov]) => o !== name && o.includes(name) && ov.n >= v.n));
    const untagged = finds.filter((f) => !modelsOf(key, f.title, rules).length).length;
    console.log(`\n${key}: ${finds.length} live, ${queued.length} queued, ${untagged} live finds with no chip`);
    for (const [name, v] of kept.slice(0, 40)) console.log(`  ${String(v.n).padStart(3)} (${v.live} live)  ${name.padEnd(28)} e.g. ${v.example}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
