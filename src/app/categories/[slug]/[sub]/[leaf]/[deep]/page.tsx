import type { Metadata } from "next";
import { CategoryView } from "../../../view";
import { categoryMetadata, queryString, resolveCategory, type ChipQuery } from "../../../../resolve";

// Car Parts sits under Motoring > Cars, so its subcategories are four levels deep.
type Params = Promise<{ slug: string; sub: string; leaf: string; deep: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, sub, leaf, deep } = await params;
  return categoryMetadata([slug, sub, leaf, deep]);
}

export default async function DeepCategoryPage({ params, searchParams }: { params: Params; searchParams: ChipQuery }) {
  const { slug, sub, leaf, deep } = await params;
  const q = await searchParams;
  const node = await resolveCategory([slug, sub, leaf, deep], queryString(q));
  return <CategoryView node={node} model={q.model ?? null} style={q.style ?? null} sort={q.sort ?? null} page={q.page ?? null} />;
}
