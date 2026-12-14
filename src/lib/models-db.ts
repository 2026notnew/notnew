/**
 * The model list (CategoryModel) and keeping Find.model / QueueItem.model in
 * step with it. Cheap enough to recompute everything after any move.
 */
import type { PrismaClient } from "@prisma/client";
import { modelOf, type ModelRule } from "./models";

type Db = Pick<PrismaClient, "categoryModel" | "find" | "queueItem">;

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

/** Recompute model for every find and live queue item; returns how many changed. */
export async function assignModels(db: Db): Promise<number> {
  const rules = await loadModels(db, { fresh: true });
  let changed = 0;
  const finds = await db.find.findMany({ select: { id: true, category: true, title: true, model: true } });
  for (const f of finds) {
    const m = modelOf(f.category, f.title, rules);
    if (m === f.model) continue;
    changed++;
    await db.find.update({ where: { id: f.id }, data: { model: m } });
  }
  const queue = await db.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] } }, select: { id: true, category: true, title: true, model: true } });
  for (const q of queue) {
    const m = modelOf(q.category, q.title, rules);
    if (m === q.model) continue;
    changed++;
    await db.queueItem.update({ where: { id: q.id }, data: { model: m } });
  }
  return changed;
}
