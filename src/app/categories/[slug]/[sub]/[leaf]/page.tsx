import type { Metadata } from "next";
import { CategoryView } from "../../view";
import { categoryMetadata, queryString, resolveCategory, type ChipQuery } from "../../../resolve";

type Params = Promise<{ slug: string; sub: string; leaf: string }>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: ChipQuery }): Promise<Metadata> {
  const { slug, sub, leaf } = await params;
  return categoryMetadata([slug, sub, leaf], await searchParams);
}

export default async function LeafCategoryPage({ params, searchParams }: { params: Params; searchParams: ChipQuery }) {
  const { slug, sub, leaf } = await params;
  const q = await searchParams;
  const node = await resolveCategory([slug, sub, leaf], queryString(q));
  return <CategoryView node={node} model={q.model ?? null} style={q.style ?? null} sort={q.sort ?? null} page={q.page ?? null} />;
}
