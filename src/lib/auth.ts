import { auth, currentUser } from "@clerk/nextjs/server";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { User } from "@prisma/client";

/**
 * Returns the NotNew User row for the signed-in Clerk user, creating it on
 * first sight. Returns null when no one is signed in.
 */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const { userId } = await auth();
  if (!userId) return null;

  const existing = await prisma.user.findUnique({ where: { clerkId: userId } });
  if (existing) return existing;

  const clerkUser = await currentUser();
  if (!clerkUser) return null;

  const email =
    clerkUser.emailAddresses[0]?.emailAddress ?? `${userId}@placeholder.notnew`;
  const baseUsername =
    clerkUser.username ??
    email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "") ??
    "collector";

  // Ensure username uniqueness with a short suffix if needed.
  let username = baseUsername;
  for (let i = 0; i < 5; i++) {
    const taken = await prisma.user.findUnique({ where: { username } });
    if (!taken) break;
    username = `${baseUsername}${Math.floor(Math.random() * 9000) + 1000}`;
  }

  // Another request may have made the row a moment ago (first page load fires several).
  return prisma.user
    .create({ data: { clerkId: userId, email, username } })
    .catch(async (e) => (await prisma.user.findUnique({ where: { clerkId: userId } })) ?? Promise.reject(e));
});

/** Moderators and admins see photo-less finds (flagged "No photo") so they can fix them. */
export async function viewerIsStaff(): Promise<boolean> {
  const user = await getCurrentUser();
  return user?.role === "ADMIN" || user?.role === "MODERATOR";
}
