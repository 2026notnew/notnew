import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { categoryOptions, favoriteCategoryKeys } from "@/lib/categories-db";
import { EditListingForm } from "./EditListingForm";
import { SITE_NAME } from "@/lib/site";
import { isCondition } from "@/lib/condition";

export const metadata: Metadata = { title: `Edit listing — ${SITE_NAME}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) notFound();
  const f = await prisma.find.findFirst({ where: { id, kind: "LISTING", submittedBy: user.id } });
  if (!f) notFound();
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="mb-2 text-sm">
        <Link href="/account/listings" className="text-zinc-500 hover:underline">← My listings</Link>
      </p>
      <h1 className="mb-6 text-3xl font-black tracking-tight">Edit listing</h1>
      <EditListingForm
        id={f.id}
        categories={await categoryOptions()}
        favorites={await favoriteCategoryKeys()}
        initial={{
          title: f.title,
          description: f.description,
          category: f.category,
          condition: isCondition(f.condition) ? f.condition : "UNKNOWN",
          price: f.priceAmount != null ? String(f.priceAmount) : "",
          currency: f.priceCurrency ?? "USD",
          bestOffer: f.bestOffer,
          location: f.location ?? "",
          delivery: f.delivery ?? "",
          images: f.images,
        }}
      />
    </main>
  );
}
