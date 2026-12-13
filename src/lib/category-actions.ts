"use server";

import { revalidatePath } from "next/cache";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, descendantKeys } from "@/lib/categories";
import { SUGGEST, keyOf, labelOf, slugOf, themeOf } from "@/lib/children";
import { DRAFT, placeInDraft } from "@/lib/category-draft";

type Tx = Prisma.TransactionClient;

async function log(tx: Tx, staff: User, action: string, categoryKey: string | null, detail: Prisma.InputJsonValue) {
  await tx.categoryLog.create({
    data: { action, categoryKey, detail, actorId: staff.id, actorName: staff.username },
  });
}

function done() {
  revalidatePath("/admin/categories");
  revalidatePath("/categories", "layout");
  revalidatePath("/", "layout");
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function cleanSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

/** Items a theme would move: those in the feeder whose theme (stored or by rule) matches. */
async function feederItemsForTheme(tx: Tx, theme: string) {
  const [finds, queue] = await Promise.all([
    tx.find.findMany({
      where: { category: { in: SUGGEST.moveFrom }, status: { not: "REJECTED" } },
      select: { id: true, title: true, theme: true },
    }),
    tx.queueItem.findMany({
      where: { category: { in: SUGGEST.moveFrom }, status: { in: ["POOL", "QUEUED"] } },
      select: { id: true, title: true, theme: true },
    }),
  ]);
  const match = (x: { title: string; theme: string | null }) => themeOf(x) === theme;
  return { finds: finds.filter(match).map((f) => f.id), queue: queue.filter(match).map((q) => q.id) };
}

// ---------------------------------------------------------------- suggestions

/** The one click: a new top-level category from a theme, and its Curiosities items moved in. */
export async function acceptSuggestion(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = str(formData, "id");
  const s = id ? await prisma.categorySuggestion.findUnique({ where: { id } }) : null;
  if (!s || s.status !== "OPEN") return;

  await prisma.$transaction(async (tx) => {
    const key = keyOf(s.theme);
    const exists = await tx.category.findUnique({ where: { key } });
    if (!exists) {
      await tx.category.create({
        data: { key, slug: slugOf(s.theme), label: labelOf(s.theme), theme: s.theme, createdByName: staff.username },
      });
    } else if (!exists.theme) {
      await tx.category.update({ where: { key }, data: { theme: s.theme } });
    }
    const { finds, queue } = await feederItemsForTheme(tx, s.theme);
    await tx.find.updateMany({ where: { id: { in: finds } }, data: { category: key } });
    await tx.queueItem.updateMany({ where: { id: { in: queue } }, data: { category: key } });
    await tx.categorySuggestion.update({
      where: { id },
      data: { status: "CREATED", decidedAt: new Date(), decidedByName: staff.username, categoryKey: key },
    });
    await log(tx, staff, "ACCEPT_SUGGESTION", key, {
      theme: s.theme,
      created: !exists,
      movedFinds: finds.length,
      movedQueue: queue.length,
      from: SUGGEST.moveFrom,
    });
  });
  done();
}

export async function dismissSuggestion(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = str(formData, "id");
  if (!id) return;
  await prisma.$transaction(async (tx) => {
    const s = await tx.categorySuggestion.findUnique({ where: { id } });
    if (!s || s.status !== "OPEN") return;
    await tx.categorySuggestion.update({
      where: { id },
      data: { status: "DISMISSED", decidedAt: new Date(), decidedByName: staff.username },
    });
    await log(tx, staff, "DISMISS_SUGGESTION", null, { theme: s.theme, count: s.count });
  });
  done();
}

// ---------------------------------------------------------------- the tree

export async function createCategory(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const label = str(formData, "label").slice(0, 80);
  if (!label) return;
  const slug = cleanSlug(str(formData, "slug") || label);
  const parentKey = str(formData, "parentKey") || null;
  const key = keyOf(label);
  if (!slug || !key) return;
  await prisma.$transaction(async (tx) => {
    if (await tx.category.findFirst({ where: { OR: [{ key }, { slug }] } })) return;
    if (parentKey && !(await tx.category.findUnique({ where: { key: parentKey } }))) return;
    await tx.category.create({
      data: { key, slug, label, blurb: str(formData, "blurb").slice(0, 300), parentKey, createdByName: staff.username },
    });
    await log(tx, staff, "CREATE", key, { label, slug, parentKey });
  });
  done();
}

/** Label, slug and blurb. The key items point at never changes. */
export async function renameCategory(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const key = str(formData, "key");
  const label = str(formData, "label").slice(0, 80);
  const slug = cleanSlug(str(formData, "slug"));
  const blurb = str(formData, "blurb").slice(0, 300);
  if (!key || !label || !slug) return;
  await prisma.$transaction(async (tx) => {
    const c = await tx.category.findUnique({ where: { key } });
    if (!c) return;
    if (slug !== c.slug && (await tx.category.findUnique({ where: { slug } }))) return;
    await tx.category.update({ where: { key }, data: { label, slug, blurb } });
    await log(tx, staff, "RENAME", key, {
      from: { label: c.label, slug: c.slug, blurb: c.blurb },
      to: { label, slug, blurb },
    });
  });
  done();
}

/** Put a category under another one, or back at the top level. */
export async function nestCategory(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const key = str(formData, "key");
  const parentKey = str(formData, "parentKey") || null;
  if (!key || key === parentKey) return;
  await prisma.$transaction(async (tx) => {
    const all = await tx.category.findMany({ select: { key: true, parentKey: true } });
    const c = all.find((x) => x.key === key);
    if (!c) return;
    if (parentKey && (!all.some((x) => x.key === parentKey) || descendantKeys(all, key).includes(parentKey))) return;
    await tx.category.update({ where: { key }, data: { parentKey } });
    await log(tx, staff, "NEST", key, { from: c.parentKey, to: parentKey });
  });
  done();
}

/** Fold one category into another: items, saved searches and children move, then it's removed. */
export async function mergeCategory(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const from = str(formData, "key");
  const into = str(formData, "into");
  if (!from || !into || from === into || from === DEFAULT_CATEGORY) return;
  await prisma.$transaction(async (tx) => {
    const all = await tx.category.findMany({ select: { key: true, parentKey: true, slug: true } });
    const src = all.find((x) => x.key === from);
    if (!src || !all.some((x) => x.key === into) || descendantKeys(all, from).includes(into)) return;
    const finds = await tx.find.updateMany({ where: { category: from }, data: { category: into } });
    const queue = await tx.queueItem.updateMany({ where: { category: from }, data: { category: into } });
    const searches = await tx.savedSearch.updateMany({ where: { category: from }, data: { category: into } });
    const kids = await tx.category.updateMany({ where: { parentKey: from }, data: { parentKey: into } });
    await tx.categorySuggestion.updateMany({ where: { categoryKey: from }, data: { categoryKey: into } });
    await tx.category.delete({ where: { key: from } });
    await log(tx, staff, "MERGE", into, {
      from,
      fromSlug: src.slug,
      movedFinds: finds.count,
      movedQueue: queue.count,
      movedSearches: searches.count,
      movedChildren: kids.count,
    });
  });
  done();
}

// ---------------------------------------------------------------- items

/** Move picked items ("f:<id>" finds, "q:<id>" queue items) to a category. One or many. */
export async function moveItems(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const to = str(formData, "to");
  const picked = formData.getAll("item").map(String);
  const finds = picked.filter((x) => x.startsWith("f:")).map((x) => x.slice(2));
  const queue = picked.filter((x) => x.startsWith("q:")).map((x) => x.slice(2));
  if (!to || (!finds.length && !queue.length)) return;
  await prisma.$transaction(async (tx) => {
    if (!(await tx.category.findUnique({ where: { key: to } }))) return;
    const before = [
      ...(await tx.find.findMany({ where: { id: { in: finds } }, select: { id: true, category: true } })).map((f) => ({ kind: "find", ...f })),
      ...(await tx.queueItem.findMany({ where: { id: { in: queue } }, select: { id: true, category: true } })).map((q) => ({ kind: "queue", ...q })),
    ];
    await tx.find.updateMany({ where: { id: { in: finds } }, data: { category: to } });
    await tx.queueItem.updateMany({ where: { id: { in: queue } }, data: { category: to } });
    await log(tx, staff, "MOVE_ITEMS", to, { count: before.length, items: before });
  });
  done();
}

// ---------------------------------------------------------------- the starting draft

/** Create the draft's new nodes, nest existing ones as drafted, and move Curiosities items in. */
export async function applyDraft(): Promise<void> {
  // Admins only: the starting tree is the owner's call.
  const staff = await requireAdmin();
  await prisma.$transaction(
    async (tx) => {
      const created: string[] = [];
      const nested: string[] = [];
      for (const n of DRAFT.nodes) {
        const have = await tx.category.findUnique({ where: { key: n.key } });
        if (!have) {
          const slug = n.slug ?? slugOf(n.label);
          if (await tx.category.findUnique({ where: { slug } })) continue;
          await tx.category.create({
            data: {
              key: n.key,
              slug,
              label: n.label,
              parentKey: n.parentKey ?? null,
              theme: n.theme && !(await tx.category.findUnique({ where: { theme: n.theme } })) ? n.theme : null,
              createdByName: staff.username,
            },
          });
          created.push(n.key);
        } else if (n.parentKey && have.parentKey !== n.parentKey) {
          await tx.category.update({ where: { key: n.key }, data: { parentKey: n.parentKey } });
          nested.push(n.key);
        }
      }
      const [finds, queue] = await Promise.all([
        tx.find.findMany({ where: { category: DEFAULT_CATEGORY, status: { not: "REJECTED" } }, select: { id: true, title: true, url: true, theme: true } }),
        tx.queueItem.findMany({ where: { category: DEFAULT_CATEGORY, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true, url: true, theme: true } }),
      ]);
      const moved: Record<string, number> = {};
      const keys = new Set((await tx.category.findMany({ select: { key: true } })).map((c) => c.key));
      for (const [kind, rows] of [["find", finds], ["queue", queue]] as const) {
        const byKey = new Map<string, string[]>();
        for (const r of rows) {
          const p = placeInDraft(r);
          if (p && keys.has(p.key)) byKey.set(p.key, [...(byKey.get(p.key) ?? []), r.id]);
        }
        for (const [key, ids] of byKey) {
          if (kind === "find") await tx.find.updateMany({ where: { id: { in: ids } }, data: { category: key } });
          else await tx.queueItem.updateMany({ where: { id: { in: ids } }, data: { category: key } });
          moved[key] = (moved[key] ?? 0) + ids.length;
        }
      }
      await log(tx, staff, "APPLY_DRAFT", null, { created, nested, moved });
    },
    { timeout: 60_000 },
  );
  done();
}
