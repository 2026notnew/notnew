import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { categoryMaps } from "@/lib/categories-db";
import { CategoryView } from "../view";

type Params = Promise<{ slug: string; sub: string }>;

async function resolve(slug: string, sub: string) {
  const { bySlug } = await categoryMaps();
  const parent = bySlug.get(slug);
  const node = bySlug.get(sub);
  return parent && node?.parentKey === parent.key ? { parent, node } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, sub } = await params;
  const r = await resolve(slug, sub);
  if (!r) return { title: "Not found — NotNew" };
  return { title: `${r.node.label} — ${r.parent.label} — NotNew`, description: r.node.blurb || r.parent.blurb };
}

export default async function SubcategoryPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ model?: string; style?: string }>;
}) {
  const { slug, sub } = await params;
  if (sub === "mid-century-modern") permanentRedirect("/categories/design?style=mid-century");
  const r = await resolve(slug, sub);
  if (!r) notFound();
  const q = await searchParams;
  return <CategoryView node={r.node} model={q.model ?? null} style={q.style ?? null} />;
}
