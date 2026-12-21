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

/**
 * Clerk keeps the username people sign in with; our row keeps the one comments show.
 * If they differ (changed in Clerk's profile window), take Clerk's, unless another
 * account already has it here.
 */
export async function syncUsernameFromClerk(user: User): Promise<User> {
  const clerkUser = await currentUser().catch(() => null);
  const name = clerkUser?.username;
  // Clerk stores usernames in lower case; keep the capitals people typed here.
  if (!name || name.toLowerCase() === user.username.toLowerCase()) return user;
  const taken = await prisma.user.findFirst({
    where: { username: { equals: name, mode: "insensitive" }, NOT: { id: user.id } },
    select: { id: true },
  });
  if (taken) return user;
  return prisma.user.update({ where: { id: user.id }, data: { username: name } });
}
