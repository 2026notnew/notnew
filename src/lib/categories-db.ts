import { findPath, topCategorySlug } from "@/lib/find-path";
import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { categoryPath, orderTree, pathLabel, type CategoryOption, type CategoryRow } from "@/lib/categories";

/** Every category, parents before children, alphabetical within a level. Once per request. */
export const getCategories = cache(async (): Promise<CategoryRow[]> => {
  const rows = await prisma.category.findMany({
    select: { key: true, slug: true, label: true, blurb: true, parentKey: true, theme: true, sortOrder: true },
  });
  return orderTree(rows);
});

/** Every category as a <select> option, labelled with its path. */
export async function categoryOptions(): Promise<CategoryOption[]> {
  const all = await getCategories();
  return all.map((c) => ({ key: c.key, label: pathLabel(all, c.key) }));
}

export async function categoryMaps() {
  const all = await getCategories();
  return {
    all,
    byKey: new Map(all.map((c) => [c.key, c])),
    bySlug: new Map(all.map((c) => [c.slug, c])),
  };
}

/** Where an old category slug points now (CategoryRedirect): the category, and the model chip when it became one; or null. */
export const redirectFor = cache(async (slug: string): Promise<{ toKey: string; model: string | null } | null> => {
  const row = await prisma.categoryRedirect.findUnique({ where: { fromSlug: slug }, select: { toKey: true, model: true } });
  return row ? { toKey: row.toKey, model: row.model } : null;
});

/** Who's looking, for stars: signed in or not, and their favorite category keys. Once per request. */
export const favoriteState = cache(async (): Promise<{ signedIn: boolean; keys: string[] }> => {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, keys: [] };
  const rows = await prisma.favoriteCategory.findMany({ where: { userId: user.id }, select: { categoryKey: true } });
  return { signedIn: true, keys: rows.map((r) => r.categoryKey) };
});

/** The signed-in user's favorite category keys (empty when signed out). */
export const favoriteCategoryKeys = async (): Promise<string[]> => (await favoriteState()).keys;

/** The canonical address of a category by slug (short slugs redirect, so links use this). Falls back to the short address. */
export async function categoryHrefs(): Promise<(slug: string | undefined | null) => string> {
  const { all, bySlug } = await categoryMaps();
  return (slug) => {
    const c = slug ? bySlug.get(slug) : undefined;
    return c ? categoryPath(all, c.key) : `/categories/${slug ?? ""}`;
  };
}

/** A find's canonical address (/finds/<top category>/<title>-<id>); build it once per request, then call it per card. */
export async function findHrefs(): Promise<(find: { id: string; title: string; category: string }) => string> {
  const all = await getCategories();
  return (find) => findPath(topCategorySlug(all, find.category), find);
}
