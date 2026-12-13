import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { CATEGORY_BY_SLUG } from "@/lib/categories";
import { CategoryView } from "./view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = CATEGORY_BY_SLUG.get(slug);
  if (!category) return { title: "Not found — NotNew" };
  return {
    title: `${category.label} — NotNew`,
    description: category.blurb,
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // Rock Posters became Posters > Rock; keep old links working.
  if (slug === "rock-posters") permanentRedirect("/categories/posters/rock");
  const category = CATEGORY_BY_SLUG.get(slug);
  if (!category) notFound();
  return <CategoryView category={category} />;
}
