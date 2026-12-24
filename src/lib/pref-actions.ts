"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getRates, getViewer } from "@/lib/fx";
import { normalizeCurrency } from "@/lib/money";
import { geocodeSearch } from "@/lib/geocode";
import { RADII } from "@/lib/search";
import { checkUsername } from "@/lib/username";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** The Account page's settings form. */
export async function savePreferences(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const rates = await getRates();
  const currency = normalizeCurrency(str(formData, "currency"), rates);
  const units = ["mi", "km"].includes(str(formData, "units")) ? str(formData, "units") : null;
  const r = Number(str(formData, "radius"));
  const radius = RADII.includes(r) ? r : null;
  const homePlace = str(formData, "homePlace").slice(0, 100);

  const before = await prisma.userPreference.findUnique({ where: { userId: user.id } });
  let home: { homePlace: string | null; homeLabel: string | null; homeLat: number | null; homeLng: number | null } | null = null;
  let problem = "";
  if (!homePlace) {
    home = { homePlace: null, homeLabel: null, homeLat: null, homeLng: null };
  } else if (homePlace !== before?.homePlace) {
    // Looked up once here, so searches near home reuse the cached answer.
    const viewer = await getViewer();
    const hit = await geocodeSearch(homePlace, viewer.country).catch(() => undefined);
    if (hit) home = { homePlace, homeLabel: hit.label, homeLat: hit.lat, homeLng: hit.lng };
    else problem = hit === undefined ? "lookup" : "place";
  }

  const freq = str(formData, "alertFrequency");
  const alertFrequency = freq === "DAILY" || freq === "WEEKLY" ? freq : "OFF";
  const data = { currency, units, radius, alertFrequency, ...(home ?? {}) } as const;
  await prisma.userPreference.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  revalidatePath("/", "layout");
  redirect(problem ? `/account?error=${problem}&place=${encodeURIComponent(homePlace)}` : "/account?saved=1");
}

/** The footer currency picker, for a signed-in person: keep the account in step with the cookie. */
export async function saveCurrency(value: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const currency = normalizeCurrency(value, await getRates());
  await prisma.userPreference.upsert({
    where: { userId: user.id },
    create: { userId: user.id, currency },
    update: { currency },
  });
}

/** Mute or unmute a category. Muting takes away its favorite star, and starring unmutes. */
export async function toggleMute(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const key = str(formData, "key");
  if (!key || !(await prisma.category.findUnique({ where: { key }, select: { key: true } }))) return;
  const id = { userId_categoryKey: { userId: user.id, categoryKey: key } };
  if (await prisma.mutedCategory.findUnique({ where: id })) {
    await prisma.mutedCategory.delete({ where: id });
  } else {
    await prisma.$transaction([
      prisma.favoriteCategory.deleteMany({ where: { userId: user.id, categoryKey: key } }),
      prisma.mutedCategory.create({ data: { userId: user.id, categoryKey: key } }),
    ]);
  }
  revalidatePath("/", "layout");
}

/** Save a find to the watchlist, or take it off. */
export async function toggleSavedFind(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const findId = str(formData, "findId");
  if (!findId || !(await prisma.find.findUnique({ where: { id: findId }, select: { id: true } }))) return;
  const id = { userId_findId: { userId: user.id, findId } };
  if (await prisma.savedFind.findUnique({ where: id })) await prisma.savedFind.delete({ where: id });
  else await prisma.savedFind.create({ data: { userId: user.id, findId } });
  revalidatePath("/", "layout");
}

/**
 * The Account page's username form. The name goes to Clerk first, so it works as a
 * sign-in name, then to our User row, which is what comments show.
 */
export async function saveUsername(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const { name, problem } = checkUsername(str(formData, "username"));
  const back = (code: string) => redirect(`/account?nameError=${code}&name=${encodeURIComponent(name.slice(0, 64))}#username`);
  if (problem) back(problem);
  if (name === user.username) redirect("/account?nameSaved=1#username");

  const taken = await prisma.user.findFirst({
    where: { username: { equals: name, mode: "insensitive" }, NOT: { id: user.id } },
    select: { id: true },
  });
  if (taken) back("taken");

  // When Username is off in the Clerk dashboard, Clerk refuses every name; it still
  // saves here as the name on comments, just not as a sign-in name yet.
  let signIn = true;
  try {
    const client = await clerkClient();
    await client.users.updateUser(user.clerkId, { username: name });
  } catch (e) {
    const code = (e as { errors?: { code?: string }[] }).errors?.[0]?.code ?? "";
    console.error("saveUsername: Clerk refused", code, e);
    if (code === "form_identifier_exists") back("taken");
    if (code.startsWith("form_username_")) back("chars");
    signIn = false;
  }

  await prisma.user.update({ where: { id: user.id }, data: { username: name } });
  revalidatePath("/", "layout");
  redirect(`/account?nameSaved=${signIn ? 1 : "display"}#username`);
}
