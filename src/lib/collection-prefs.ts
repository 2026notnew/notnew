import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export type CollectionPrefs = { signedIn: boolean; favorites: string[]; muted: string[] };

/** The signed-in person's starred and muted collection slugs. Once per request. */
export const collectionPrefs = cache(async (): Promise<CollectionPrefs> => {
  const user = await getCurrentUser();
  if (!user) return { signedIn: false, favorites: [], muted: [] };
  const rows = await prisma.collectionPref.findMany({ where: { userId: user.id }, select: { slug: true, state: true } });
  return {
    signedIn: true,
    favorites: rows.filter((r) => r.state === "FAVORITE").map((r) => r.slug),
    muted: rows.filter((r) => r.state === "MUTED").map((r) => r.slug),
  };
});
