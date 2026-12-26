/**
 * The approved category pass (docs/category-pass/tree.txt, 2026-12-26).
 *
 * Adds the "N" categories, makes three renames (each old address gets a
 * CategoryRedirect), and re-files finds into the new homes by deterministic
 * title-word rules. It never deletes, merges or rolls up a category and never
 * folds a 4th-level category into chips: the tree's "folds in" and "moves up"
 * notes (Tape & Reel, Music Memorabilia, Outerwear, Dresses & Suits ...) are
 * deliberately NOT carried out, because Chris said no roll-ups.
 *
 * Rules of the road:
 *  - a find moves only when exactly one rule target matches its title (the
 *    highest-weight matches decide; a tie between different targets leaves it),
 *  - a rule only looks at finds sitting directly in its `from` categories, so a
 *    find already in a sub is never touched, and the move stays inside the
 *    find's family unless the rule is a `misfile` (a wrong-family fix the tree
 *    lists: trains, Native American items, watch ads, Curiosities, kimono),
 *  - nothing is ever nested under Curiosities,
 *  - every move writes a FindMove row (batch) and an undo file.
 *
 * Stages: `misfile` (renames + wrong-family fixes), then one per family key
 * (ART, BOOKS_PAPER, ...), or `all`. Dry run unless --apply.
 *
 * Usage (from app/):
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/apply-category-pass.ts [--stage misfile|FAMILYKEY|all] [--samples N] [--apply]
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/apply-category-pass.ts --undo docs/category-pass/undo-....json [--apply]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const ACTOR = "NotNew Staff";

import { CATS, RULES, RENAMES, CHIPS, type Cat, type Rule } from "../src/lib/category-pass-rules";


const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const compile = (src: string) => new RegExp(`(?<![a-z0-9])(?:${src})(?![a-z0-9])`, "i");
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Live = { key: string; slug: string; label: string; parentKey: string | null; sortOrder: number };

async function main() {
  const args = process.argv.slice(2);
  const arg = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const apply = args.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const say = (s = "") => console.log(s);

  const undoFile = arg("--undo");
  if (undoFile) return undo(prisma, undoFile, apply);

  const stage = arg("--stage") ?? "all";
  const samples = Number(arg("--samples") ?? 0);
  const live = await prisma.category.findMany({ select: { key: true, slug: true, label: true, parentKey: true, sortOrder: true } });
  const byKey = new Map<string, Live>(live.map((c) => [c.key, c]));
  const specByKey = new Map(CATS.map((c) => [c.key, c]));
  const parentOf = (k: string) => byKey.get(k)?.parentKey ?? specByKey.get(k)?.parentKey ?? null;
  const familyOf = (k: string): string => {
    let cur = k;
    for (let i = 0; i < 6; i++) {
      const p = parentOf(cur);
      if (!p) return cur;
      cur = p;
    }
    throw new Error(`cycle at ${k}`);
  };
  const depthOf = (k: string): number => (parentOf(k) ? 1 + depthOf(parentOf(k)!) : 0);

  // sanity: every parent exists, depth stays within 3 levels, keys do not clash with other labels
  for (const c of CATS) {
    if (!byKey.has(c.parentKey) && !specByKey.has(c.parentKey)) throw new Error(`parent ${c.parentKey} of ${c.key} is missing`);
    if (depthOf(c.key) > 2) throw new Error(`${c.key} would be deeper than 3 levels`);
    const e = byKey.get(c.key);
    if (e && (e.label !== c.label || e.parentKey !== c.parentKey)) throw new Error(`${c.key} exists as "${e.label}" under ${e.parentKey}`);
  }
  for (const r of RULES) {
    if (!byKey.has(r.to) && !specByKey.has(r.to)) throw new Error(`rule "${r.id}" targets missing ${r.to}`);
    for (const f of r.from) if (!byKey.has(f)) throw new Error(`rule "${r.id}" reads missing ${f}`);
    if (!r.misfile && r.from.some((f) => familyOf(f) !== familyOf(r.to))) throw new Error(`rule "${r.id}" leaves its family but is not a misfile`);
    if (familyOf(r.to) === "COLLECTIBLES" && depthOf(r.to) >= 2 && parentOf(r.to) === "CURIOSITIES") throw new Error("nothing nests under Curiosities");
  }
  for (const c of CATS) if (parentOf(c.key) === "CURIOSITIES") throw new Error("nothing nests under Curiosities");

  // which rules and categories this stage covers
  const inStage = (r: Rule) => (stage === "all" ? true : stage === "misfile" ? !!r.misfile : !r.misfile && familyOf(r.to) === stage);
  const rules = RULES.filter(inStage);
  const stageCats = new Set<string>(rules.map((r) => r.to));
  if (stage !== "misfile") for (const c of CATS) if (stage === "all" || familyOf(c.key) === stage) stageCats.add(c.key);
  for (const k of [...stageCats]) {
    let p = parentOf(k);
    while (p && specByKey.has(p)) {
      stageCats.add(p);
      p = parentOf(p);
    }
  }
  const toCreate = CATS.filter((c) => stageCats.has(c.key) && !byKey.has(c.key)).sort((a, b) => depthOf(a.key) - depthOf(b.key));
  const takenSlugs = new Set(live.map((c) => c.slug));
  const renames = stage === "misfile" || stage === "all" ? RENAMES.filter((r) => byKey.get(r.key)?.label !== r.label) : [];
  for (const r of renames) if (takenSlugs.has(r.slug)) throw new Error(`slug ${r.slug} is taken`);
  const slugFor = new Map<string, string>();
  for (const c of toCreate) {
    let s = c.slug ?? slugify(c.label);
    if (takenSlugs.has(s)) s = `${slugify(byKey.get(c.parentKey)?.label ?? specByKey.get(c.parentKey)?.label ?? c.parentKey)}-${s}`;
    if (takenSlugs.has(s)) throw new Error(`slug ${s} for ${c.key} is taken`);
    takenSlugs.add(s);
    slugFor.set(c.key, s);
  }
  for (const r of renames) takenSlugs.add(r.slug);

  // decide the moves
  const sources = [...new Set(rules.flatMap((r) => r.from))];
  const finds = await prisma.find.findMany({
    where: { category: { in: sources }, status: { not: "REJECTED" } },
    select: { id: true, title: true, category: true, model: true },
  });
  const compiled = rules.map((r) => ({ r, any: r.any.map(compile), none: (r.none ?? []).map(compile) }));
  const tally = new Map<string, { n: number; ex: string[] }>();
  const moves: { id: string; from: string; to: string; rule: string; model: string | null }[] = [];
  let ambiguous = 0;
  const ambiguousEx: string[] = [];
  for (const f of finds) {
    const t = norm(f.title);
    const hits = compiled.filter((c) => c.r.from.includes(f.category) && c.any.some((re) => re.test(t)) && !c.none.some((re) => re.test(t)));
    if (!hits.length) continue;
    const top = Math.max(...hits.map((h) => h.r.weight ?? 0));
    const best = hits.filter((h) => (h.r.weight ?? 0) === top);
    const targets = new Set(best.map((h) => h.r.to));
    if (targets.size > 1) {
      ambiguous++;
      if (ambiguousEx.length < 8) ambiguousEx.push(`${f.title.slice(0, 70)}  [${[...targets].join(" | ")}]`);
      continue;
    }
    const hit = best[0];
    if (hit.r.to === f.category) continue;
    moves.push({ id: f.id, from: f.category, to: hit.r.to, rule: hit.r.id, model: f.model });
    const e = tally.get(hit.r.id) ?? { n: 0, ex: [] };
    e.n++;
    if (e.ex.length < samples) e.ex.push(f.title.slice(0, 90));
    tally.set(hit.r.id, e);
  }

  say(`${apply ? "" : "(dry) "}stage ${stage}: ${renames.length} renames, ${toCreate.length} categories to create, ${moves.length} finds to move, ${ambiguous} ambiguous left alone, ${finds.length} finds read`);
  for (const r of renames) say(`  rename ${r.key}: "${byKey.get(r.key)?.label}" -> "${r.label}", /${byKey.get(r.key)?.slug} -> /${r.slug} (redirect)`);
  let bad = 0;
  say("\n  moved | tree  | off   | rule");
  for (const r of rules) {
    const got = tally.get(r.id)?.n ?? 0;
    const off = r.expect ? Math.round(((got - r.expect) / r.expect) * 100) : null;
    const flag = off !== null && Math.abs(off) > 25 ? "  <-- >25% OFF" : "";
    if (flag) bad++;
    say(`  ${String(got).padStart(5)} | ${String(r.expect ?? "").padStart(5)} | ${off === null ? "     " : (off > 0 ? "+" : "") + off + "%"}`.padEnd(30) + ` | ${r.id}${flag}`);
    for (const x of tally.get(r.id)?.ex ?? []) say(`            ${x}`);
  }
  if (ambiguousEx.length) say(`\n  ambiguous examples (left alone):\n    ${ambiguousEx.join("\n    ")}`);
  const modelDrops = moves.filter((m) => m.model).length;
  say(`\n  ${bad} rules more than 25% off the tree; ${modelDrops} moved finds carry a model chip (kept only if the new category has that chip)`);
  const bySource = new Map<string, number>();
  for (const m of moves) bySource.set(m.from, (bySource.get(m.from) ?? 0) + 1);
  say(`  moved out of: ${[...bySource].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  if (!apply) return prisma.$disconnect();

  const batch = `category-pass-${stage}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const undoDoc = { batch, stage, created: [] as string[], renames: [] as object[], redirects: [] as string[], chips: [] as object[], moves: [] as object[] };
  const sortNext = new Map<string, number>();
  for (const c of live) if (c.parentKey) sortNext.set(c.parentKey, Math.max(sortNext.get(c.parentKey) ?? 0, c.sortOrder));

  await prisma.$transaction(
    async (tx) => {
      const log = (action: string, categoryKey: string, detail: object) => tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail: { ...detail, batch } } });
      for (const r of renames) {
        const old = byKey.get(r.key)!;
        await tx.categoryRedirect.create({ data: { fromSlug: old.slug, fromKey: r.key, toKey: r.key, batch } });
        await tx.category.update({ where: { key: r.key }, data: { label: r.label, slug: r.slug } });
        await log("RENAME", r.key, { from: { label: old.label, slug: old.slug }, to: { label: r.label, slug: r.slug } });
        undoDoc.renames.push({ key: r.key, label: old.label, slug: old.slug });
        undoDoc.redirects.push(old.slug);
      }
      for (const c of toCreate) {
        const sortOrder = (sortNext.get(c.parentKey) ?? 0) + 1;
        sortNext.set(c.parentKey, sortOrder);
        await tx.category.create({ data: { key: c.key, slug: slugFor.get(c.key)!, label: c.label, parentKey: c.parentKey, blurb: c.blurb ?? "", sortOrder, createdByName: ACTOR } });
        await log("CREATE", c.key, { label: c.label, slug: slugFor.get(c.key), parentKey: c.parentKey });
        undoDoc.created.push(c.key);
      }
      for (const chip of CHIPS) {
        if (!stageCats.has(chip.categoryKey)) continue;
        const have = await tx.categoryModel.findUnique({ where: { categoryKey_slug: { categoryKey: chip.categoryKey, slug: chip.slug } } });
        if (have) continue;
        await tx.categoryModel.create({ data: { ...chip, source: "staff" } });
        undoDoc.chips.push({ categoryKey: chip.categoryKey, slug: chip.slug });
      }
      const targets = [...new Set(moves.map((m) => m.to))];
      const chipsAt = new Map<string, Set<string>>();
      for (const k of targets) chipsAt.set(k, new Set((await tx.categoryModel.findMany({ where: { categoryKey: k }, select: { slug: true } })).map((x) => x.slug)));
      const groups = new Map<string, typeof moves>();
      for (const m of moves) groups.set(`${m.from}>${m.to}>${m.rule}`, [...(groups.get(`${m.from}>${m.to}>${m.rule}`) ?? []), m]);
      for (const g of groups.values()) {
        const to = g[0].to;
        const ids = g.map((m) => m.id);
        const keep = g.filter((m) => m.model && chipsAt.get(to)?.has(m.model)).map((m) => m.id);
        await tx.find.updateMany({ where: { id: { in: ids }, model: null }, data: { category: to } });
        await tx.find.updateMany({ where: { id: { in: ids }, model: { not: null }, NOT: { id: { in: keep } } }, data: { category: to, model: null } });
        await tx.find.updateMany({ where: { id: { in: keep } }, data: { category: to } });
        await tx.findMove.createMany({ data: g.map((m) => ({ findId: m.id, fromKey: m.from, toKey: m.to, alsoIn: [], rule: m.rule, batch })) });
      }
      // Rolleiflex finds in Rollei take the chip
      if (stageCats.has(CHIPS[0].categoryKey)) {
        const n = await tx.find.updateMany({ where: { category: CHIPS[0].categoryKey, model: null, title: { contains: "rolleiflex", mode: "insensitive" } }, data: { model: "rolleiflex" } });
        say(`  Rolleiflex chip set on ${n.count} finds`);
      }
      for (const m of moves) undoDoc.moves.push({ id: m.id, from: m.from, to: m.to, model: m.model });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  mkdirSync("docs/category-pass", { recursive: true });
  const file = `docs/category-pass/undo-${batch}.json`;
  writeFileSync(file, JSON.stringify(undoDoc));
  say(`\ndone: ${renames.length} renamed, ${toCreate.length} created, ${moves.length} finds moved (batch ${batch})\nundo: ${file}`);
  await prisma.$disconnect();
}

async function undo(prisma: Awaited<typeof import("../src/lib/prisma")>["prisma"], file: string, apply: boolean) {
  const u = JSON.parse(readFileSync(file, "utf8")) as { batch: string; created: string[]; renames: { key: string; label: string; slug: string }[]; redirects: string[]; chips: { categoryKey: string; slug: string }[]; moves: { id: string; from: string; to: string; model: string | null }[] };
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);
  const here = await prisma.find.findMany({ where: { id: { in: u.moves.map((m) => m.id) } }, select: { id: true, category: true } });
  const cur = new Map(here.map((f) => [f.id, f.category]));
  const back = u.moves.filter((m) => cur.get(m.id) === m.to);
  say(`${back.length} of ${u.moves.length} finds are still where the pass put them and go back; ${u.created.length} categories removed if empty; ${u.renames.length} renames reverted`);
  const stuck: string[] = [];
  if (!apply) return prisma.$disconnect();
  await prisma.$transaction(
    async (tx) => {
      const byDest = new Map<string, typeof back>();
      for (const m of back) byDest.set(m.from, [...(byDest.get(m.from) ?? []), m]);
      for (const [from, g] of byDest) {
        await tx.find.updateMany({ where: { id: { in: g.map((m) => m.id) } }, data: { category: from } });
        for (const m of g.filter((x) => x.model)) await tx.find.update({ where: { id: m.id }, data: { model: m.model } });
      }
      await tx.findMove.deleteMany({ where: { batch: u.batch } });
      for (const c of u.chips) await tx.categoryModel.deleteMany({ where: { categoryKey: c.categoryKey, slug: c.slug } });
      for (const key of [...u.created].reverse()) {
        const [f, q, k] = await Promise.all([tx.find.count({ where: { category: key } }), tx.queueItem.count({ where: { category: key } }), tx.category.count({ where: { parentKey: key } })]);
        if (f || q || k) {
          stuck.push(key);
          continue;
        }
        await tx.findCategory.deleteMany({ where: { categoryKey: key } });
        await tx.category.delete({ where: { key } });
      }
      for (const r of u.renames) await tx.category.update({ where: { key: r.key }, data: { label: r.label, slug: r.slug } });
      await tx.categoryRedirect.deleteMany({ where: { fromSlug: { in: u.redirects }, batch: u.batch } });
      await tx.categoryLog.create({ data: { action: "UNDO", categoryKey: null, actorName: ACTOR, detail: { batch: u.batch, file } } });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  say(`undone${stuck.length ? `; kept (not empty): ${stuck.join(", ")}` : ""}`);
  await prisma.$disconnect();
}

if (process.argv[1]?.endsWith("apply-category-pass.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
