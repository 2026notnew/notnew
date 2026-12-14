import { prisma } from "@/lib/prisma";
import { posterSubcategories } from "@/lib/posters";
import { routeToThemed, type ThemedCategory } from "@/lib/children";
import { loadThemes } from "@/lib/themes-db";

/** Child slugs for an item (Posters: rock, advertising). */
export async function subcategoriesFor(
  category: string,
  item: { title: string; url?: string | null; theme?: string | null },
): Promise<string[]> {
  return posterSubcategories(category, item);
}

/**
 * Where an automated item goes: if it landed in the feeder (Curiosities) and
 * its theme has a category of its own, that category; otherwise unchanged.
 */
export function routeByTheme(
  category: string,
  item: { title: string; theme?: string | null },
  themed: ThemedCategory[],
): string {
  return routeToThemed(category, item, themed);
}

export async function themedCategories() {
  await loadThemes(prisma);
  return prisma.category.findMany({ where: { theme: { not: null } }, select: { key: true, theme: true, parentKey: true } });
}
