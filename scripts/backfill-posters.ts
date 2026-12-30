/**
 * Apply the Posters rules (config/posters.json) to every queue item and find.
 * Moves posters into POSTERS, sets their children, and prints a review list.
 * Dry run unless --apply. No network, no model calls.
 *
 *   tsx scripts/backfill-posters.ts [--apply] [--json out.json]
 */
import { linked } from "../src/lib/member-listings";
import { writeFileSync } from "node:fs";
import { prisma } from "../src/lib/prisma";
import { POSTER_RULES, classifyPoster } from "../src/lib/posters";

const apply = process.argv.includes("--apply");
const jsonAt = process.argv.indexOf("--json");
const jsonOut = jsonAt > 0 ? process.argv[jsonAt + 1] : null;

type Row = {
  kind: "queue" | "find";
  id: string;
  title: string;
  url: string;
  theme: string | null;
  status: string;
  category: string;
  subcategories: string[];
};

async function main() {
  const queue = await prisma.queueItem.findMany({
    select: { id: true, title: true, url: true, theme: true, status: true, category: true, subcategories: true },
  });
  const finds = await prisma.find.findMany({
    select: { id: true, title: true, url: true, status: true, category: true, subcategories: true },
  });
  const rows: Row[] = [
    ...queue.map((q) => ({ kind: "queue" as const, ...q })),
    ...linked(finds).map((f) => ({ kind: "find" as const, theme: null, ...f })),
  ];

  const out: (Row & { to: string; subs: string[]; unsure: string[]; movedIn: boolean })[] = [];
  for (const r of rows) {
    const v = classifyPoster(POSTER_RULES, r);
    if (!v.poster && r.category !== "POSTERS") continue;
    const unsure = [...v.unsure];
    if (!v.poster) unsure.push("was Rock Posters but no poster word or poster shop");
    out.push({ ...r, to: "POSTERS", subs: v.subcategories, unsure, movedIn: r.category !== "POSTERS" });
  }

  if (apply) {
    for (const o of out) {
      const data = { category: "POSTERS" as const, subcategories: o.subs };
      if (o.kind === "queue") await prisma.queueItem.update({ where: { id: o.id }, data });
      else await prisma.find.update({ where: { id: o.id }, data });
    }
  }

  const count = (k: "queue" | "find") => {
    const x = out.filter((o) => o.kind === k);
    const has = (s: string) => x.filter((o) => o.subs.includes(s));
    return {
      posters: x.length,
      rock: has("rock").length,
      advertising: has("advertising").length,
      both: x.filter((o) => o.subs.includes("rock") && o.subs.includes("advertising")).length,
      postersOnly: x.filter((o) => o.subs.length === 0).length,
      movedIn: x.filter((o) => o.movedIn).length,
      unsure: x.filter((o) => o.unsure.length).length,
    };
  };
  console.log(apply ? "APPLIED" : "DRY RUN (use --apply to write)");
  console.log("queue:", JSON.stringify(count("queue")));
  console.log("finds:", JSON.stringify(count("find")));
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(out, null, 1));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
