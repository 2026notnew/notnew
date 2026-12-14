import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { categoryMaps } from "@/lib/categories-db";
import { CategoryView } from "./view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = (await categoryMaps()).bySlug.get(slug);
  if (!category) return { title: "Not found — NotNew" };
  return { title: `${category.label} — NotNew`, description: category.blurb };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ model?: string }>;
}) {
  const { slug } = await params;
  // Rock Posters became Posters > Rock; keep old links working.
  if (slug === "rock-posters") permanentRedirect("/categories/posters/rock");
  const { bySlug, byKey } = await categoryMaps();
  const node = bySlug.get(slug);
  if (!node) notFound();
  // A nested category's canonical URL is under its parent.
  const parent = node.parentKey ? byKey.get(node.parentKey) : undefined;
  if (parent) permanentRedirect(`/categories/${parent.slug}/${node.slug}`);
  return <CategoryView node={node} model={(await searchParams).model ?? null} />;
}
