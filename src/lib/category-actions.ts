"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { runCategorySuggestions } from "@/lib/suggest-run";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/admin";
import { DEFAULT_CATEGORY, descendantKeys, fitsUnder } from "@/lib/categories";
import { SUGGEST, keyOf, labelOf, slugOf, themeOf } from "@/lib/children";
import { addThemes, loadThemes } from "@/lib/themes-db";
import { hasKeyword, words } from "@/lib/posters";
import { matchesAny } from "@/lib/keywords";
import { BRAND_KEYWORDS, CHILD_KEYWORDS, WATCH_BRANDS } from "@/lib/watch-brands";
import { assignModels } from "@/lib/models-db";
import { DRAFT, placeInDraft } from "@/lib/category-draft";
import { getCurrentUser } from "@/lib/auth";
import { cleanName, readSuggestion, underLimit, USER_SUGGEST } from "@/lib/user-suggestions";

type Tx = Prisma.TransactionClient;

async function log(tx: Tx, staff: User, action: string, categoryKey: string | null, detail: Prisma.InputJsonValue) {
  await tx.categoryLog.create({
    data: { action, categoryKey, detail, actorId: staff.id, actorName: staff.username },
  });
}

function done() {
  // Items may have changed maker, so their model chip may have too.
  after(() => assignModels(prisma).then(() => undefined));
  revalidatePath("/admin/categories");
  revalidatePath("/categories", "layout");
  revalidatePath("/", "layout");
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function cleanSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

/** Items a theme would move: those in the feeder whose theme (stored or by rule) matches. */
/** Rock/Advertising tags belong to Posters; moving anywhere else drops them. */
const tagsFor = (to: string) => (to === "POSTERS" ? {} : { subcategories: [] as string[] });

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
  await loadThemes(tx);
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
    const free = async (slug: string, prefix: string) =>
      (await tx.category.findFirst({ where: { slug } })) ? `${prefix}-${slug}` : slug;

    // Where it goes: top level, an existing parent, or a parent made now ("new:Jewelry").
    let parentKey: string | null = null;
    let parentSlug = "";
    if (s.parentKey?.startsWith("new:")) {
      const label = s.parentKey.slice(4);
      parentKey = keyOf(label);
      const p = await tx.category.findUnique({ where: { key: parentKey } });
      if (!p) {
        parentSlug = await free(slugOf(label), "c");
        await tx.category.create({ data: { key: parentKey, slug: parentSlug, label, createdByName: staff.username } });
        await log(tx, staff, "CREATE", parentKey, { label, slug: parentSlug, parentKey: null, forSuggestion: s.theme });
      } else parentSlug = p.slug;
    } else if (s.parentKey) {
      const p = await tx.category.findUnique({ where: { key: s.parentKey } });
      if (!p) return;
      parentKey = p.key;
      parentSlug = p.slug;
    }

    const maker = s.theme.includes("/") ? s.theme.slice(s.theme.indexOf("/") + 1) : null;
    // A watch maker from config/watch-brands.json keeps its official name, key, slug and every spelling.
    const brand = maker && parentKey?.startsWith("WATCHES") ? WATCH_BRANDS.find((b) => b.theme === maker) : undefined;
    const label = brand?.label ?? s.label ?? labelOf(maker ?? s.theme);
    const key = brand?.key ?? (parentKey ? `${parentKey}_${keyOf(label)}` : keyOf(s.theme));
    // A maker's theme is its name, unless another category already routes on that name.
    let theme = maker ?? s.theme;
    if (maker && !brand && (await tx.category.findFirst({ where: { theme, NOT: { key } } }))) theme = `${maker} ${parentSlug.replace(/-/g, " ")}`;
    if (maker) await addThemes(tx, [{ theme, keywords: brand ? (BRAND_KEYWORDS.get(brand.theme)?.length ? BRAND_KEYWORDS.get(brand.theme)! : [maker]) : [maker] }], "staff");

    const exists = await tx.category.findUnique({ where: { key } });
    if (!exists) {
      const slug = brand?.slug && !(await tx.category.findFirst({ where: { slug: brand.slug } })) ? brand.slug : parentKey ? await free(slugOf(label), parentSlug) : slugOf(s.theme);
      await tx.category.create({
        data: { key, slug, label, theme, parentKey, createdByName: staff.username },
      });
    } else if (!exists.theme) {
      await tx.category.update({ where: { key }, data: { theme } });
    }

    let finds: string[];
    let queue: string[];
    if (maker && parentKey) {
      // Everything sitting directly in the parent that names the maker.
      const [f, q] = await Promise.all([
        tx.find.findMany({ where: { category: parentKey, status: { not: "REJECTED" } }, select: { id: true, title: true } }),
        tx.queueItem.findMany({ where: { category: parentKey, status: { in: ["POOL", "QUEUED"] } }, select: { id: true, title: true } }),
      ]);
      const spelled = brand ? [...(BRAND_KEYWORDS.get(brand.theme) ?? []), ...(CHILD_KEYWORDS.get(brand.theme) ?? [])] : [];
      const named = (x: { title: string }) => (spelled.length ? matchesAny(words(x.title), spelled) : hasKeyword(words(x.title), maker));
      finds = f.filter(named).map((x) => x.id);
      queue = q.filter(named).map((x) => x.id);
    } else {
      ({ finds, queue } = await feederItemsForTheme(tx, s.theme));
    }
    await tx.find.updateMany({ where: { id: { in: finds } }, data: { category: key } });
    await tx.queueItem.updateMany({ where: { id: { in: queue } }, data: { category: key } });
    await tx.categorySuggestion.update({
      where: { id },
      data: { status: "CREATED", decidedAt: new Date(), decidedByName: staff.username, categoryKey: key },
    });
    await log(tx, staff, "ACCEPT_SUGGESTION", key, {
      theme: s.theme,
      label,
      parentKey,
      created: !exists,
      movedFinds: finds.length,
      movedQueue: queue.length,
      from: maker ? [parentKey] : SUGGEST.moveFrom,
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
    if (parentKey && !fitsUnder(await tx.category.findMany({ select: { key: true, parentKey: true } }), null, parentKey)) return;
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
    if (!fitsUnder(all, key, parentKey)) return;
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
    // Whoever starred the merged category keeps a star on where it went.
    const stars = await tx.favoriteCategory.findMany({ where: { categoryKey: from }, select: { userId: true } });
    await tx.favoriteCategory.createMany({ data: stars.map((s) => ({ userId: s.userId, categoryKey: into })), skipDuplicates: true });
    // Mutes go along too, unless that person starred where it went.
    const mutes = await tx.mutedCategory.findMany({ where: { categoryKey: from }, select: { userId: true } });
    const starredInto = new Set((await tx.favoriteCategory.findMany({ where: { categoryKey: into }, select: { userId: true } })).map((s) => s.userId));
    await tx.mutedCategory.createMany({ data: mutes.filter((m) => !starredInto.has(m.userId)).map((m) => ({ userId: m.userId, categoryKey: into })), skipDuplicates: true });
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
    await tx.find.updateMany({ where: { id: { in: finds } }, data: { category: to, ...tagsFor(to) } });
    await tx.queueItem.updateMany({ where: { id: { in: queue } }, data: { category: to, ...tagsFor(to) } });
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

// ---------------------------------------------------------------- flags

/** Resolve a flag, moving the find to another category first when one is picked. */
export async function resolveFlagWithCategory(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const id = str(formData, "id");
  const to = str(formData, "to");
  const flag = id ? await prisma.flag.findUnique({ where: { id }, select: { status: true, reason: true, findId: true } }) : null;
  if (!flag || flag.status !== "OPEN") return;
  await prisma.$transaction(async (tx) => {
    const find = await tx.find.findUnique({ where: { id: flag.findId }, select: { category: true } });
    let moved: { from: string; to: string } | null = null;
    if (to && find && find.category !== to && (await tx.category.findUnique({ where: { key: to } }))) {
      await tx.find.update({ where: { id: flag.findId }, data: { category: to, ...tagsFor(to) } });
      moved = { from: find.category, to };
      await log(tx, staff, "MOVE_ITEMS", to, { count: 1, via: "flag", flagId: id, items: [{ kind: "find", id: flag.findId, category: find.category }] });
    }
    await tx.flag.update({ where: { id }, data: { status: "RESOLVED" } });
    await log(tx, staff, "RESOLVE_FLAG", moved?.to ?? null, { flagId: id, reason: flag.reason, findId: flag.findId, moved });
  });
  revalidatePath("/admin", "layout");
  revalidatePath(`/finds/${flag.findId}`);
  done();
}

// ---------------------------------------------------------------- suggestions from users

export type UserSuggestState = { error?: string; ok?: string } | null;

/** A signed-in user suggests another existing category, or a new one, for a find. */
export async function suggestCategoryForFind(_prev: UserSuggestState, formData: FormData): Promise<UserSuggestState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to suggest a category." };
  if (user.status !== "ACTIVE") return { error: "Your account can't make suggestions right now." };
  const findId = str(formData, "findId");
  const find = findId
    ? await prisma.find.findFirst({ where: { id: findId, status: "APPROVED" }, select: { category: true } })
    : null;
  if (!find) return { error: "That find isn't available." };

  const cats = await prisma.category.findMany({ select: { key: true, slug: true, label: true } });
  const read = readSuggestion(
    { to: str(formData, "to"), name: str(formData, "name"), parent: str(formData, "parent") },
    cats,
    find.category,
  );
  if (!read.ok) return { error: read.error };

  const mine = await prisma.userCategorySuggestion.findFirst({ where: { findId, userId: user.id, status: "OPEN" } });
  const data = { targetKey: read.targetKey, name: read.name, parentKey: read.parentKey, groupKey: read.groupKey };
  if (mine) {
    await prisma.userCategorySuggestion.update({ where: { id: mine.id }, data });
    return { ok: "Updated your suggestion. A moderator will look at it." };
  }
  const today = await prisma.userCategorySuggestion.count({
    where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 864e5) } },
  });
  if (!underLimit(today)) return { error: `That's ${USER_SUGGEST.perDay} suggestions in a day. Try again tomorrow.` };
  await prisma.userCategorySuggestion.create({ data: { ...data, findId, userId: user.id } });
  revalidatePath("/admin/categories");
  return { ok: "Thanks. A moderator will look at it." };
}

/**
 * A moderator's call on one group of open suggestions: accept (move the finds
 * to the suggested category, creating a new one if needed), merge (a new name
 * goes into an existing category instead) or dismiss.
 */
export async function decideUserSuggestions(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  const groupKey = str(formData, "group");
  const decision = str(formData, "decision");
  if (!groupKey || !["accept", "merge", "dismiss"].includes(decision)) return;
  const rows = await prisma.userCategorySuggestion.findMany({
    where: { groupKey, status: "OPEN" },
    include: { user: { select: { username: true } } },
  });
  if (!rows.length) return;

  await prisma.$transaction(async (tx) => {
    let resultKey: string | null = null;
    let created = false;
    if (decision === "merge") {
      const into = str(formData, "into");
      if (!(await tx.category.findUnique({ where: { key: into } }))) return;
      resultKey = into;
    } else if (decision === "accept") {
      if (rows[0].targetKey) {
        if (!(await tx.category.findUnique({ where: { key: rows[0].targetKey } }))) return;
        resultKey = rows[0].targetKey;
      } else {
        const label = cleanName(str(formData, "label") || rows[0].name || "");
        const key = label ? keyOf(label) : "";
        const slug = label ? slugOf(label) : "";
        if (!label || !key || !slug) return;
        const parent = str(formData, "parent");
        const parentKey = parent && (await tx.category.findUnique({ where: { key: parent } })) ? parent : null;
        const same = await tx.category.findFirst({ where: { OR: [{ key }, { slug }] } });
        if (same) {
          resultKey = same.key;
        } else {
          await tx.category.create({ data: { key, slug, label, parentKey, createdByName: staff.username } });
          await log(tx, staff, "CREATE", key, { label, slug, parentKey, via: "user suggestions" });
          resultKey = key;
          created = true;
        }
      }
    }
    const status = decision === "dismiss" ? "DISMISSED" : decision === "merge" ? "MERGED" : "ACCEPTED";
    const findIds = [...new Set(rows.map((r) => r.findId))];
    let moved: { id: string; category: string }[] = [];
    if (resultKey) {
      moved = (await tx.find.findMany({ where: { id: { in: findIds } }, select: { id: true, category: true } })).filter(
        (f) => f.category !== resultKey,
      );
      await tx.find.updateMany({ where: { id: { in: moved.map((f) => f.id) } }, data: { category: resultKey, ...tagsFor(resultKey) } });
    }
    await tx.userCategorySuggestion.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status, decidedAt: new Date(), decidedByName: staff.username, resultKey },
    });
    await log(tx, staff, `USER_SUGGESTIONS_${status}`, resultKey, {
      group: groupKey,
      suggestions: rows.length,
      suggestedBy: [...new Set(rows.map((r) => r.user.username))],
      created,
      moved: moved.map((f) => ({ kind: "find", id: f.id, category: f.category })),
    });
  });
  done();
}

// ---------------------------------------------------------------- on-demand suggestion run

/** "Check for new categories": the nightly suggestion job, now. Logged; one run at a time. */
export async function checkForNewCategories(): Promise<void> {
  const staff = await requireStaff();
  const run = await runCategorySuggestions(prisma);
  if (run.busy) redirect("/admin/categories?checked=busy");
  await prisma.$transaction((tx) =>
    log(tx, staff, "CHECK_SUGGESTIONS", null, {
      themes: run.themes.length,
      newlyShown: run.newlyShown,
      dropped: run.dropped,
    }),
  );
  done();
  redirect(`/admin/categories?checked=${run.newlyShown.length}`);
}
