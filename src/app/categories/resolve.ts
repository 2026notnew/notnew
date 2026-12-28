import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { categoryMaps, getCategories, redirectFor } from "@/lib/categories-db";
import { ancestorsOf, categoryPath, type CategoryRow } from "@/lib/categories";
import { SITE_NAME } from "@/lib/site";
import { withModel } from "@/lib/chips";

// Old addresses from before CategoryRedirect; every later move is a row there.
const RETIRED: Record<string, string> = {
  "rock-posters": "/categories/posters/music-concert",
  "mid-century-modern": "/categories/furniture?style=mid-century",
};
// Renamed slugs: old -> new.
const RENAMED: Record<string, string> = { music: "records", instruments: "musical-instruments" };

// A slug that is live today wins over the old-name map: Posters > Music took
// the slug "music" that Records once had, and must not be sent to Records.
function liveSlug(bySlug: Map<string, unknown>, slug: string): string {
  return bySlug.has(slug) ? slug : (RENAMED[slug] ?? slug);
}

/**
 * The category a /categories/a/b/c path names, by its last slug (slugs are
 * unique). Any other path to it (an old parent, a missing level) redirects to
 * the canonical one, so links survive the tree being rearranged.
 */
export async function resolveCategory(slugs: string[], query = ""): Promise<CategoryRow> {
  const last = slugs[slugs.length - 1];
  if (RETIRED[last]) permanentRedirect(RETIRED[last]);
  const { bySlug } = await categoryMaps();
  const target = liveSlug(bySlug, last);
  const node = bySlug.get(target);
  if (!node) {
    // A retired or re-slugged category: its old address goes where its finds went.
    const to = await redirectFor(target);
    if (to) permanentRedirect(categoryPath(await getCategories(), to.toKey) + withModel(query, to.model));
    notFound();
  }
  const canonical = categoryPath(await getCategories(), node.key);
  if (canonical !== `/categories/${slugs.join("/")}`) permanentRedirect(canonical + query);
  return node;
}

export async function categoryMetadata(
  slugs: string[],
  query: { model?: string; style?: string; sort?: string; page?: string } = {},
): Promise<Metadata> {
  const last = slugs[slugs.length - 1];
  const { bySlug } = await categoryMaps();
  const node = bySlug.get(liveSlug(bySlug, last));
  if (!node) return { title: `Not found — ${SITE_NAME}` };
  const up = ancestorsOf(await getCategories(), node.key).reverse();
  // Chip, sort and page variants all name the same category: point them at its
  // plain address and keep them out of search indexes (they are a crawl space).
  const filtered = Boolean(query.model || query.style || query.sort || query.page);
  return {
    title: [node.label, ...up.map((c) => c.label), `${SITE_NAME}`].join(" — "),
    description: node.blurb || up[0]?.blurb,
    alternates: { canonical: categoryPath(await getCategories(), node.key) },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export type ChipQuery = Promise<{ model?: string; style?: string; sort?: string; page?: string }>;

export function queryString(q: { model?: string; style?: string; sort?: string; page?: string }): string {
  const p = new URLSearchParams();
  if (q.model) p.set("model", q.model);
  if (q.style) p.set("style", q.style);
  if (q.sort) p.set("sort", q.sort);
  if (q.page) p.set("page", q.page);
  const s = p.toString();
  return s ? `?${s}` : "";
}
