"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

/** Star or unstar a category for the signed-in user. */
export async function toggleFavoriteCategory(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const key = String(formData.get("key") ?? "");
  if (!key || !(await prisma.category.findUnique({ where: { key }, select: { key: true } }))) return;
  const id = { userId_categoryKey: { userId: user.id, categoryKey: key } };
  if (await prisma.favoriteCategory.findUnique({ where: id })) {
    await prisma.favoriteCategory.delete({ where: id });
  } else {
    await prisma.$transaction([
      prisma.mutedCategory.deleteMany({ where: { userId: user.id, categoryKey: key } }),
      prisma.favoriteCategory.create({ data: { userId: user.id, categoryKey: key } }),
    ]);
  }
  revalidatePath("/", "layout");
}
