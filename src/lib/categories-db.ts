import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { orderTree, pathLabel, type CategoryOption, type CategoryRow } from "@/lib/categories";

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

