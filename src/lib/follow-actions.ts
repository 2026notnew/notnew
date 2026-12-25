"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getViewer } from "@/lib/fx";
import { getAccount } from "@/lib/prefs";
import { getCategories } from "@/lib/categories-db";
import { geocodeSearch } from "@/lib/geocode";
import { categoryScope, followKey, followLabel, hasFilters, parseSearch, toKm } from "@/lib/search";
import { STYLE_CONFIG } from "@/lib/styles";
import { chipHref, knownChips, parseChips } from "@/lib/chips";
import { categoryPath } from "@/lib/categories";

/** More than this and the email would be all searches; the oldest has to go first. */
const MAX_FOLLOWED = 25;

/** The Follow button on /search: the form carries the page's own query string. */
export async function followSearch(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/search");
  const qs = String(formData.get("qs") ?? "").slice(0, 2000);
  const p = Object.fromEntries([...new URLSearchParams(qs).keys()].map((k) => {
    const all = new URLSearchParams(qs).getAll(k);
    return [k, all.length > 1 ? all : all[0]];
  }));
  const [viewer, account, cats] = await Promise.all([getViewer(), getAccount(), getCategories()]);
  const pref = account?.pref;
  const f = parseSearch(p, viewer.country, { unit: pref?.units === "mi" || pref?.units === "km" ? pref.units : null, within: pref?.radius });
  const back = `/search?${qs}`;
  if (!hasFilters(f)) redirect(back);
  const count = await prisma.followedSearch.count({ where: { userId: user.id } });
  if (count >= MAX_FOLLOWED) redirect(`${back}&follow=full`);
  const origin = f.near ? await geocodeSearch(f.near, f.countries?.length === 1 ? f.countries[0] : viewer.country).catch(() => null) : null;
  const scope = categoryScope(cats, f.cats);
  const labels = cats.filter((c) => scope?.picked.includes(c.slug)).map((c) => c.label);
  const query = followKey(f);
  await prisma.followedSearch.upsert({
    where: { userId_query: { userId: user.id, query } },
    create: {
      userId: user.id,
      query,
      label: followLabel(f, labels, viewer.currency),
      country: viewer.country,
      currency: viewer.currency,
      ...(origin ? { lat: origin.lat, lng: origin.lng, km: toKm(f.within, f.unit) } : {}),
    },
    update: {},
  });
  revalidatePath("/account");
  redirect(`${back}&follow=on`);
}

/**
 * "Follow this filter" on a category page: the category plus the chosen model and
 * style chips, saved as a followed search (so the same new-finds email covers it).
 * Models are either-or, styles too, and both must match, as on the page.
 */
export async function followFilter(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const slug = String(formData.get("cat") ?? "").trim().toLowerCase();
  const cats = await getCategories();
  const cat = cats.find((c) => c.slug === slug);
  if (!cat) redirect("/categories");
  const here = categoryPath(cats, cat.key);
  const models = await prisma.categoryModel.findMany({ where: { categoryKey: cat.key }, select: { slug: true, label: true } });
  const model = knownChips(parseChips(String(formData.get("model") ?? "")), models.map((m) => m.slug));
  const style = knownChips(parseChips(String(formData.get("style") ?? "")), STYLE_CONFIG.styles.map((s) => s.slug));
  const back = chipHref(here, { model, style });
  if (!user) redirect(back);
  const [viewer, account] = await Promise.all([getViewer(), getAccount()]);
  const pref = account?.pref;
  const f = parseSearch({ cat: cat.slug, model: model.join(","), style: style.join(",") }, viewer.country, { unit: pref?.units === "mi" || pref?.units === "km" ? pref.units : null, within: pref?.radius });
  if ((await prisma.followedSearch.count({ where: { userId: user.id } })) >= MAX_FOLLOWED) redirect("/account#followed");
  const chipLabels = [
    ...model.map((m) => models.find((x) => x.slug === m)?.label ?? m),
    ...style.map((st) => STYLE_CONFIG.styles.find((x) => x.slug === st)?.label ?? st),
  ];
  const query = followKey(f);
  await prisma.followedSearch.upsert({
    where: { userId_query: { userId: user.id, query } },
    create: { userId: user.id, query, label: followLabel(f, [cat.label], viewer.currency, chipLabels), country: viewer.country, currency: viewer.currency },
    update: {},
  });
  revalidatePath("/account");
  redirect(back);
}

export async function unfollowSearch(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const id = String(formData.get("id") ?? "");
  await prisma.followedSearch.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/account");
  const back = String(formData.get("back") ?? "");
  redirect(back.startsWith("/search?") || back.startsWith("/categories/") ? back : "/account#followed");
}
