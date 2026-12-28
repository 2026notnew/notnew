import type { Metadata } from "next";
import { CategoryView } from "./view";
import { categoryMetadata, queryString, resolveCategory, type ChipQuery } from "../resolve";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: ChipQuery }): Promise<Metadata> {
  return categoryMetadata([(await params).slug], await searchParams);
}

export default async function CategoryPage({ params, searchParams }: { params: Params; searchParams: ChipQuery }) {
  const q = await searchParams;
  const node = await resolveCategory([(await params).slug], queryString(q));
  return <CategoryView node={node} model={q.model ?? null} style={q.style ?? null} sort={q.sort ?? null} page={q.page ?? null} />;
}
