/**
 * One category per car brand under Cars (docs/car-brands/README.md).
 * Creates the 35 brands, moves whole cars into them, and lists brochures, badges, parts and dealer items in their
 * brand as well. Rules: src/lib/car-brands.ts, shared with the importer.
 * Dry run by default. Run --apply and --undo on the live site through deploy/prod/with-live-db.sh, which takes a
 * backup first.
 *
 * Usage (app folder): node ../deploy/with-env.mjs . npx tsx scripts/car-brands.ts [--apply | --undo]
 */
import { writeFileSync } from "node:fs";
import type { Prisma } from "@prisma/client";
import { BRANDS, NEW_BRANDS, carBrandRoute } from "../src/lib/car-brands";

const BATCH = "car-brands-2027-01-02";
const ACTOR = "car-brands.ts";
const PARENT = "CARS";
const TX = { timeout: 300_000, maxWait: 20_000 };

type Client = (typeof import("../src/lib/prisma"))["prisma"];
type Detail = {
  batch: string;
  created: string[];
  queueMoves: [id: string, from: string, to: string][];
  queueAlso: [id: string, added: string[]][];
};

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  try {
    if (process.argv.includes("--undo")) await undo(prisma);
    else await run(prisma, process.argv.includes("--apply"));
  } finally {
    await prisma.$disconnect();
  }
}

async function run(prisma: Client, apply: boolean) {
  const taken = await prisma.category.findMany({
    where: { OR: [{ key: { in: NEW_BRANDS.map((b) => b.key) } }, { slug: { in: NEW_BRANDS.map((b) => b.slug) } }] },
    select: { key: true, slug: true },
  });
  if (taken.length) throw new Error(`already there: ${taken.map((t) => `${t.key} (${t.slug})`).join(", ")}`);
  const redirects = await prisma.categoryRedirect.findMany({ where: { fromSlug: { in: NEW_BRANDS.map((b) => b.slug) } } });
  if (redirects.length) throw new Error(`address already redirects: ${redirects.map((r) => r.fromSlug).join(", ")}`);

  const cats = await prisma.category.findMany({ select: { key: true } });
  const valid = new Set([...cats.map((c) => c.key), ...NEW_BRANDS.map((b) => b.key)]);
  const from = cats.map((c) => c.key).filter((k) => /^(CARS|CARS_PARTS.*|AUTOMOTIVE|AUTOMOTIVE_AUTOMOBILIA|AUTOMOBILIA_.*|PETROLIANA.*)$/.test(k));
  const finds = await prisma.find.findMany({
    where: { category: { in: from }, status: { not: "REJECTED" } },
    select: { id: true, title: true, category: true, alsoIn: { select: { categoryKey: true } } },
  });
  const queue = await prisma.queueItem.findMany({
    where: { category: { in: from }, status: { in: ["QUEUED", "POOL"] } },
    select: { id: true, title: true, category: true, alsoIn: true },
  });

  const plan = <T extends { title: string; category: string }>(items: T[], has: (x: T) => string[]) =>
    items.flatMap((x) => {
      const v = carBrandRoute(x.category, x.title, valid);
      const add = v.alsoIn.filter((k) => !has(x).includes(k));
      return v.category !== x.category || add.length ? [{ x, to: v.category, add, rule: v.rule! }] : [];
    });
  const f = plan(finds, (x) => x.alsoIn.map((a) => a.categoryKey));
  const q = plan(queue, (x) => x.alsoIn);

  const all = [...f.map((p) => ({ ...p, kind: "find" })), ...q.map((p) => ({ ...p, kind: "queue" }))];
  const into = (key: string, kind: string) => all.filter((p) => p.kind === kind && p.to === key && p.x.category !== key).length;
  const also = (key: string) => all.filter((p) => p.add.includes(key)).length;
  const sum = (n: (key: string) => number) => BRANDS.reduce((t, b) => t + n(b.key), 0);
  const report = [
    `${apply ? "APPLIED" : "DRY RUN"} batch ${BATCH}`,
    "",
    "| Brand | Live cars moved in | Queued cars moved in | Also listed |",
    "|---|---:|---:|---:|",
    ...BRANDS.map((b) => `| ${b.label}${NEW_BRANDS.includes(b) ? "" : " (already there)"} | ${into(b.key, "find")} | ${into(b.key, "queue")} | ${also(b.key)} |`),
    `| Total | ${sum((k) => into(k, "find"))} | ${sum((k) => into(k, "queue"))} | ${sum(also)} |`,
    "",
    ...all
      .map((p) => `${p.to !== p.x.category ? "move" : "also"} ${p.kind.padEnd(5)} ${p.x.category} -> ${p.to !== p.x.category ? p.to : p.add.join(" + ")}  ${p.x.title}`)
      .sort(),
    "",
    "Left in Cars, no brand:",
    ...[...finds, ...queue].filter((x) => x.category === PARENT && carBrandRoute(PARENT, x.title, valid).category === PARENT).map((x) => `  ${x.title}`).sort(),
  ].join("\n");
  console.log(report);
  if (!apply) return writeFileSync("docs/car-brands/dry-run.txt", report + "\n");

  await prisma.$transaction(async (tx) => {
    await tx.category.createMany({
      data: NEW_BRANDS.map((b) => ({ key: b.key, slug: b.slug, label: b.label, parentKey: PARENT, blurb: `${b.label} cars, with brochures, badges, parts and dealer items.`, createdByName: "NotNew Staff" })),
    });
    for (const p of f) {
      if (p.to !== p.x.category) await tx.find.update({ where: { id: p.x.id }, data: { category: p.to } });
    }
    await tx.findMove.createMany({ data: f.filter((p) => p.to !== p.x.category).map((p) => ({ findId: p.x.id, fromKey: p.x.category, toKey: p.to, rule: p.rule, batch: BATCH })) });
    await tx.findCategory.createMany({ data: f.flatMap((p) => p.add.map((categoryKey) => ({ findId: p.x.id, categoryKey, origin: "AUTOMATED" as const, rule: BATCH }))) });
    for (const p of q) await tx.queueItem.update({ where: { id: p.x.id }, data: { category: p.to, alsoIn: [...p.x.alsoIn, ...p.add] } });
    const detail: Detail = {
      batch: BATCH,
      created: NEW_BRANDS.map((b) => b.key),
      queueMoves: q.filter((p) => p.to !== p.x.category).map((p) => [p.x.id, p.x.category, p.to]),
      queueAlso: q.filter((p) => p.add.length).map((p) => [p.x.id, p.add]),
    };
    await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: null, actorName: ACTOR, detail: detail as unknown as Prisma.InputJsonValue } });
  }, TX);
  console.log("applied");
}

async function undo(prisma: Client) {
  const log = await prisma.categoryLog.findFirst({ where: { action: "APPLY_TREE", actorName: ACTOR }, orderBy: { createdAt: "desc" } });
  const d = log?.detail as unknown as Detail | undefined;
  if (!d?.created) throw new Error(`${BATCH} isn't applied here`);
  await prisma.$transaction(async (tx) => {
    for (const m of await tx.findMove.findMany({ where: { batch: BATCH } })) await tx.find.updateMany({ where: { id: m.findId, category: m.toKey }, data: { category: m.fromKey } });
    for (const [id, from, to] of d.queueMoves) await tx.queueItem.updateMany({ where: { id, category: to }, data: { category: from } });
    await tx.findCategory.deleteMany({ where: { rule: BATCH } });
    for (const [id, added] of d.queueAlso) {
      const q = await tx.queueItem.findUnique({ where: { id }, select: { alsoIn: true } });
      if (q) await tx.queueItem.update({ where: { id }, data: { alsoIn: q.alsoIn.filter((k) => !added.includes(k)) } });
    }
    // Anything filed in or listed under a brand since the apply goes back to Cars, or the delete would be refused.
    const gone = { category: { in: d.created } };
    await tx.find.updateMany({ where: gone, data: { category: PARENT } });
    await tx.queueItem.updateMany({ where: gone, data: { category: PARENT } });
    await tx.savedSearch.updateMany({ where: gone, data: { category: PARENT } });
    for (const q of await tx.queueItem.findMany({ where: { alsoIn: { hasSome: d.created } }, select: { id: true, alsoIn: true } })) {
      await tx.queueItem.update({ where: { id: q.id }, data: { alsoIn: q.alsoIn.filter((k) => !d.created.includes(k)) } });
    }
    await tx.category.deleteMany({ where: { key: { in: d.created } } });
    await tx.findMove.deleteMany({ where: { batch: BATCH } });
    await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: null, actorName: ACTOR, detail: { undo: BATCH } } });
  }, TX);
  console.log("undone");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
