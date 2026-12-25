/**
 * Fold a maker's model categories into model chips (2026-12-25), so a model is a filter, not a 4th level:
 *   Wristwatches > Rolex > Rolex Submariner  ->  Wristwatches > Rolex, chip "Submariner".
 * For every child of --parent (one category level down) it:
 *   - makes or reuses the model chip (CategoryModel) with the child's theme words as keywords;
 *   - moves its finds and queue items to the parent, setting Find.model / QueueItem.model by the chip rules;
 *   - re-points its second-category rows, saved searches, stars and mutes to the parent;
 *   - writes a CategoryRedirect from the old slug to <parent>?model=<chip>, then deletes the child.
 * The child's Theme row stays (inert without a category); finds routed by it now file under the parent.
 * Only leaf children fold (a child with children of its own is skipped and reported).
 *
 * Dry run by default (writes docs/fold-children-<parent>/). --apply: one transaction, finds logged as FindMove
 * batch fold-<parent>-2026-12-25. --undo: puts the categories back (needs the APPLY log; see README written by the dry run).
 *
 * --map CHILD_KEY=chip-slug (repeatable) joins a child to an existing chip of another name, e.g.
 *   --map WATCHES_ROLEX_ROLEX_OYSTER=oyster-perpetual
 *
 * Usage (app folder): node ../deploy/with-env.mjs . npx tsx scripts/fold-children.ts --parent WATCHES_ROLEX [--map K=slug] [--apply | --undo]
 * Reuse for Omega, Marvel, Lionel...: change --parent. Back up the database first.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

type Move = { kind: "find" | "queue"; id: string; title: string; from: string; model: string | null };

async function main() {
  const i = process.argv.indexOf("--parent");
  const parentKey = i >= 0 ? process.argv[i + 1] : "";
  if (!parentKey) throw new Error("--parent <CATEGORY_KEY> is required");
  const apply = process.argv.includes("--apply");
  const undo = process.argv.includes("--undo");
  const BATCH = `fold-${parentKey.toLowerCase()}-2026-12-25`;
  const ACTOR = "fold-children.ts";
  const { prisma } = await import("../src/lib/prisma");
  const { planFold } = await import("../src/lib/fold-children");
  const { modelOf } = await import("../src/lib/models");
  if (undo) return undoIt(prisma, parentKey, BATCH, ACTOR);

  const cats = await prisma.category.findMany({ select: { key: true, slug: true, label: true, blurb: true, theme: true, parentKey: true, sortOrder: true, childAxis: true } });
  const parent = cats.find((c) => c.key === parentKey);
  if (!parent) throw new Error(`no category ${parentKey}`);
  if (await prisma.findMove.count({ where: { batch: BATCH } })) throw new Error(`${BATCH} already applied; --undo first`);
  const kids = cats.filter((c) => c.parentKey === parentKey);
  const folded = kids.filter((c) => !cats.some((x) => x.parentKey === c.key));
  const skipped = kids.filter((c) => !folded.includes(c));

  const themes = await prisma.theme.findMany({ select: { theme: true, keywords: true } });
  const themeWords = new Map(themes.map((t) => [t.theme, t.keywords]));
  const models = await prisma.categoryModel.findMany({ where: { categoryKey: parentKey }, orderBy: { position: "asc" } });
  const into = new Map(process.argv.flatMap((a, n) => (process.argv[n - 1] === "--map" && a.includes("=") ? [a.split("=") as [string, string]] : [])));
  // Loose words that only mean something inside the parent ("postwar" inside Lionel) become chip keywords too.
  const childWords = new Map(Object.entries((JSON.parse(readFileSync("config/child-keywords.json", "utf8")) as { children: Record<string, string[]> }).children));
  const steps = planFold(parent, folded, models, themeWords, into, childWords);
  const rules = [...models.filter((m) => !steps.some((s) => s.model.slug === m.slug)), ...steps.map((s) => s.model)].map((m) => ({ categoryKey: parentKey, slug: m.slug, label: m.label, keywords: m.keywords }));

  const keys = folded.map((c) => c.key);
  const finds = await prisma.find.findMany({ where: { category: { in: keys } }, select: { id: true, title: true, category: true, model: true } });
  const queue = await prisma.queueItem.findMany({ where: { category: { in: keys } }, select: { id: true, title: true, category: true, model: true, status: true } });
  const moves: Move[] = [
    ...finds.map((f) => ({ kind: "find" as const, id: f.id, title: f.title, from: f.category, model: modelOf(parentKey, f.title, rules) })),
    ...queue.map((q) => ({ kind: "queue" as const, id: q.id, title: q.title, from: q.category, model: modelOf(parentKey, q.title, rules) })),
  ];
  const slugOf = new Map(steps.map((s) => [s.child.key, s.model.slug]));
  // Items whose title names another model than the page they were on: the chip rules (longest keyword wins) decide.
  const differ = moves.filter((m) => m.model !== slugOf.get(m.from));

  const also = await prisma.findCategory.findMany({ where: { categoryKey: { in: keys } }, select: { findId: true, categoryKey: true } });
  const favs = await prisma.favoriteCategory.findMany({ where: { categoryKey: { in: keys } } });
  const mutes = await prisma.mutedCategory.findMany({ where: { categoryKey: { in: keys } } });
  const saved = await prisma.savedSearch.findMany({ where: { category: { in: keys } }, select: { id: true, category: true } });

  const report = [
    `Fold ${parent.label} (${parentKey}) model categories into chips. ${apply ? "APPLIED" : "DRY RUN"} batch ${BATCH}`,
    ``,
    ...steps.map((s) => {
      const n = moves.filter((m) => m.from === s.child.key).length;
      return `${s.child.label.padEnd(26)} /categories/.../${s.child.slug.padEnd(28)} -> ?model=${s.model.slug.padEnd(16)} ${s.existing ? "existing chip" : "NEW chip"}  ${String(n).padStart(4)} items`;
    }),
    skipped.length ? `\nSkipped (have children of their own): ${skipped.map((c) => c.key).join(", ")}` : "",
    `\n${moves.length} items move to ${parent.label} (${finds.length} finds, ${queue.length} queue). ${differ.length} get a different chip than the page they were on, or none:`,
    ...differ.slice(0, 60).map((m) => `  ${m.kind} ${m.id} ${slugOf.get(m.from)} -> ${m.model ?? "(no chip)"}  ${m.title.slice(0, 90)}`),
    `\nsecond-category rows re-pointed or dropped: ${also.length}; stars ${favs.length}; mutes ${mutes.length}; saved searches ${saved.length}`,
  ].join("\n");
  console.log(report);
  const dir = `docs/fold-children-${parentKey.toLowerCase()}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/dry-run.txt`, report + "\n");
  writeFileSync(`${dir}/moves.tsv`, moves.map((m) => [m.kind, m.id, m.from, m.model ?? "", m.title].join("\t")).join("\n") + "\n");
  if (!apply) return prisma.$disconnect();

  await prisma.$transaction(
    async (tx) => {
      let position = Math.max(-1, ...models.map((m) => m.position)) + 1;
      for (const s of steps) {
        await tx.categoryModel.upsert({
          where: { categoryKey_slug: { categoryKey: parentKey, slug: s.model.slug } },
          create: { categoryKey: parentKey, slug: s.model.slug, label: s.model.label, keywords: s.model.keywords, position: position++, source: "staff" },
          update: { keywords: s.model.keywords },
        });
      }
      for (const m of moves) {
        if (m.kind === "find") {
          await tx.find.update({ where: { id: m.id }, data: { category: parentKey, model: m.model } });
          await tx.findMove.create({ data: { findId: m.id, fromKey: m.from, toKey: parentKey, rule: "fold model category into chip", batch: BATCH } });
        } else {
          await tx.queueItem.update({ where: { id: m.id }, data: { category: parentKey, model: m.model } });
        }
      }
      // A second category that is now the find's own primary (or an ancestor of it) is dropped; the rest move up.
      const have = new Set((await tx.findCategory.findMany({ where: { categoryKey: parentKey }, select: { findId: true } })).map((r) => r.findId));
      const primary = new Map((await tx.find.findMany({ where: { id: { in: also.map((a) => a.findId) } }, select: { id: true, category: true } })).map((f) => [f.id, f.category]));
      for (const a of also) {
        await tx.findCategory.delete({ where: { findId_categoryKey: { findId: a.findId, categoryKey: a.categoryKey } } });
        if (primary.get(a.findId) === parentKey || have.has(a.findId)) continue;
        have.add(a.findId);
        await tx.findCategory.create({ data: { findId: a.findId, categoryKey: parentKey, rule: "fold model category into chip" } });
      }
      for (const f of favs) await tx.favoriteCategory.upsert({ where: { userId_categoryKey: { userId: f.userId, categoryKey: parentKey } }, create: { userId: f.userId, categoryKey: parentKey }, update: {} });
      for (const m of mutes) await tx.mutedCategory.upsert({ where: { userId_categoryKey: { userId: m.userId, categoryKey: parentKey } }, create: { userId: m.userId, categoryKey: parentKey }, update: {} });
      await tx.savedSearch.updateMany({ where: { category: { in: keys } }, data: { category: parentKey } });
      for (const s of steps) {
        await tx.categoryRedirect.upsert({
          where: { fromSlug: s.child.slug },
          create: { fromSlug: s.child.slug, fromKey: s.child.key, toKey: parentKey, model: s.model.slug, batch: BATCH },
          update: { fromKey: s.child.key, toKey: parentKey, model: s.model.slug, batch: BATCH },
        });
      }
      // Redirects that pointed at a folded child now point at the parent, on its chip.
      for (const s of steps) await tx.categoryRedirect.updateMany({ where: { toKey: s.child.key, NOT: { fromSlug: s.child.slug } }, data: { toKey: parentKey, model: s.model.slug } });
      await tx.category.deleteMany({ where: { key: { in: keys } } });
      await tx.categoryLog.create({
        data: {
          action: "APPLY_TREE",
          categoryKey: parentKey,
          actorName: ACTOR,
          detail: {
            batch: BATCH,
            categories: folded.map((c) => ({ ...c, model: slugOf.get(c.key) })),
            queueMoves: moves.filter((m) => m.kind === "queue").map((m) => [m.id, m.from]),
            second: also.map((a) => [a.findId, a.categoryKey]),
            favs: favs.map((f) => [f.userId, f.categoryKey]),
            mutes: mutes.map((f) => [f.userId, f.categoryKey]),
            saved: saved.map((s) => [s.id, s.category]),
            newModels: steps.filter((s) => !s.existing).map((s) => s.model.slug),
          },
        },
      });
    },
    { timeout: 300_000 },
  );
  const { assignModels } = await import("../src/lib/models-db");
  const { loadModels } = await import("../src/lib/models-db");
  await loadModels(prisma, { fresh: true });
  console.log(`done; assignModels changed ${await assignModels(prisma)} items`);
  await prisma.$disconnect();
}

async function undoIt(prisma: (typeof import("../src/lib/prisma"))["prisma"], parentKey: string, BATCH: string, ACTOR: string) {
  const log = await prisma.categoryLog.findFirst({ where: { action: "APPLY_TREE", actorName: ACTOR, categoryKey: parentKey, detail: { path: ["batch"], equals: BATCH } }, orderBy: { createdAt: "desc" } });
  if (!log) throw new Error(`${BATCH} isn't applied here`);
  type Cat = { key: string; slug: string; label: string; blurb: string; theme: string | null; parentKey: string | null; sortOrder: number; childAxis: string | null };
  const d = log.detail as unknown as { categories: Cat[]; queueMoves: [string, string][]; second: [string, string][]; favs: [string, string][]; mutes: [string, string][]; saved: [string, string][]; newModels: string[] };
  await prisma.$transaction(
    async (tx) => {
      for (const c of d.categories as (Cat & { model: string })[]) {
        await tx.category.create({ data: { key: c.key, slug: c.slug, label: c.label, blurb: c.blurb, theme: c.theme, parentKey: c.parentKey, sortOrder: c.sortOrder, childAxis: c.childAxis } });
      }
      const fm = await tx.findMove.findMany({ where: { batch: BATCH } });
      for (const m of fm) await tx.find.updateMany({ where: { id: m.findId, category: m.toKey }, data: { category: m.fromKey, model: null } });
      for (const [id, from] of d.queueMoves) await tx.queueItem.updateMany({ where: { id, category: parentKey }, data: { category: from, model: null } });
      for (const [findId, categoryKey] of d.second) {
        await tx.findCategory.deleteMany({ where: { findId, categoryKey: parentKey } });
        await tx.findCategory.upsert({ where: { findId_categoryKey: { findId, categoryKey } }, create: { findId, categoryKey, rule: "undo fold" }, update: {} });
      }
      for (const [userId, categoryKey] of d.favs) await tx.favoriteCategory.upsert({ where: { userId_categoryKey: { userId, categoryKey } }, create: { userId, categoryKey }, update: {} });
      for (const [userId, categoryKey] of d.mutes) await tx.mutedCategory.upsert({ where: { userId_categoryKey: { userId, categoryKey } }, create: { userId, categoryKey }, update: {} });
      for (const [id, category] of d.saved) await tx.savedSearch.updateMany({ where: { id }, data: { category } });
      await tx.categoryRedirect.deleteMany({ where: { batch: BATCH } });
      await tx.categoryModel.deleteMany({ where: { categoryKey: parentKey, slug: { in: d.newModels } } });
      await tx.findMove.deleteMany({ where: { batch: BATCH } });
      await tx.categoryLog.create({ data: { action: "APPLY_TREE", categoryKey: parentKey, actorName: ACTOR, detail: { undo: BATCH } } });
    },
    { timeout: 300_000 },
  );
  console.log("undone (a nightly assignModels run recomputes chips; Find.model is cleared for moved items)");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
