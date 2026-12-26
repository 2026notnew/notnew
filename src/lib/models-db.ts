/**
 * The model list (CategoryModel) and keeping Find.model / QueueItem.model in
 * step with it. Cheap enough to recompute everything after any move.
 */
import type { PrismaClient } from "@prisma/client";
import { modelsOf, type ModelRule } from "./models";
import { STYLE_CONFIG, inStyleScope, stylesOf } from "./styles";

type Db = Pick<PrismaClient, "categoryModel" | "find" | "queueItem" | "category">;

let cached: { at: number; rules: ModelRule[] } | null = null;

export async function loadModels(db: Pick<PrismaClient, "categoryModel">, opts: { fresh?: boolean } = {}): Promise<ModelRule[]> {
  if (!opts.fresh && cached && Date.now() - cached.at < 60_000) return cached.rules;
  const rules = await db.categoryModel.findMany({
    orderBy: [{ categoryKey: "asc" }, { position: "asc" }],
    select: { categoryKey: true, slug: true, label: true, keywords: true },
  });
  cached = { at: Date.now(), rules };
  return rules;
}

/** Recompute model chips (makers) and style chips (Design) for every find and live queue item; returns how many changed. */
export async function assignModels(db: Db): Promise<number> {
  const rules = await loadModels(db, { fresh: true });
  const parents = new Map((await db.category.findMany({ select: { key: true, parentKey: true } })).map((c) => [c.key, c.parentKey]));
  const styled = (key: string) => inStyleScope(key, (k) => parents.get(k) ?? null, STYLE_CONFIG.scope);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  let changed = 0;
  const select = { id: true, category: true, title: true, model: true, models: true, styles: true, sellerText: true } as const;
  const finds = await db.find.findMany({ select });
  for (const f of finds) {
    const ms = modelsOf(f.category, f.title, rules);
    const s = styled(f.category) ? stylesOf(f.title, f.sellerText) : [];
    if ((ms[0] ?? null) === f.model && same(ms, f.models) && same(s, f.styles)) continue;
    changed++;
    await db.find.update({ where: { id: f.id }, data: { model: ms[0] ?? null, models: ms, styles: s } });
  }
  const queue = await db.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] } }, select });
  for (const q of queue) {
    const ms = modelsOf(q.category, q.title, rules);
    const s = styled(q.category) ? stylesOf(q.title, q.sellerText) : [];
    if ((ms[0] ?? null) === q.model && same(ms, q.models) && same(s, q.styles)) continue;
    changed++;
    await db.queueItem.update({ where: { id: q.id }, data: { model: ms[0] ?? null, models: ms, styles: s } });
  }
  return changed;
}
