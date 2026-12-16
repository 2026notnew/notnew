import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getCategories } from "@/lib/categories-db";
import { mutedScope } from "@/lib/favorites";

/** The signed-in person's settings, muted categories and saved find ids. Once per request. */
export const getAccount = cache(async () => {
  const user = await getCurrentUser();
  if (!user) return null;
  const [pref, muted, saved] = await Promise.all([
    prisma.userPreference.findUnique({ where: { userId: user.id } }),
    prisma.mutedCategory.findMany({ where: { userId: user.id }, select: { categoryKey: true } }),
    prisma.savedFind.findMany({ where: { userId: user.id }, select: { findId: true } }),
  ]);
  return {
    user,
    pref,
    muted: muted.map((m) => m.categoryKey),
    saved: new Set(saved.map((s) => s.findId)),
  };
});

/** A Prisma filter that leaves out the viewer's muted categories (see mutedScope). */
export async function muteFilter(viewingKey: string | null = null): Promise<Prisma.FindWhereInput> {
  const account = await getAccount();
  if (!account?.muted.length) return {};
  const scope = mutedScope(await getCategories(), account.muted, viewingKey);
  if (!scope) return {};
  // A second category counts too: muting Automotive also hides car posters.
  return { NOT: { OR: [{ category: { in: scope.keys } }, { alsoIn: { some: { categoryKey: { in: scope.keys } } } }, { subcategories: { hasSome: scope.slugs } }] } };
}

/** For FindCard's save button: the set of saved ids, or undefined when signed out. */
export async function savedIds(): Promise<Set<string> | undefined> {
  return (await getAccount())?.saved;
}
