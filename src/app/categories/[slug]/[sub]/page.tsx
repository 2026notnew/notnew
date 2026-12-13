import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CATEGORY_BY_SLUG } from "@/lib/categories";
import { POSTER_CHILDREN } from "@/lib/posters";
import { CategoryView } from "../view";

type Params = Promise<{ slug: string; sub: string }>;

function resolve(slug: string, sub: string) {
  const category = CATEGORY_BY_SLUG.get(slug);
  const child = POSTER_CHILDREN.find((c) => c.slug === sub);
  return category?.value === "POSTERS" && child ? { category, child } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, sub } = await params;
  const r = resolve(slug, sub);
  if (!r) return { title: "Not found — NotNew" };
  return { title: `${r.child.label} ${r.category.label} — NotNew`, description: r.child.blurb };
}

export default async function SubcategoryPage({ params }: { params: Params }) {
  const { slug, sub } = await params;
  const r = resolve(slug, sub);
  if (!r) notFound();
  return <CategoryView category={r.category} sub={r.child.slug} />;
}
