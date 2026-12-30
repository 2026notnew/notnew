import type { Metadata } from "next";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { memberListingsEnabled } from "@/lib/member-listings";
import { listingState } from "@/lib/listing-form";
import { markListingAvailable, markListingSold, takeDownListing } from "@/lib/listing-actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { findHrefs } from "@/lib/categories-db";
import { isPhotoUrl } from "@/lib/photos";
import { formatMoney } from "@/lib/money";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `My listings — ${SITE_NAME}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const btn = "rounded border border-zinc-300 px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const TONE = {
  live: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  wait: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  gone: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  no: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
} as const;

export default async function MyListingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="mb-4 text-zinc-600 dark:text-zinc-400">Sign in to see your listings.</p>
        <SignInButton mode="modal">
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-black">Sign in</button>
        </SignInButton>
      </main>
    );
  }
  const staff = user.role === "ADMIN" || user.role === "MODERATOR";
  const finds = await prisma.find.findMany({
    where: { kind: "LISTING", submittedBy: user.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, category: true, images: true, status: true, availability: true, price: true, priceAmount: true, priceCurrency: true, bestOffer: true, createdAt: true, holdReason: true },
  });
  const href = await findHrefs();

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-end justify-between gap-4">
        <h1 className="text-3xl font-black tracking-tight">My listings</h1>
        {(memberListingsEnabled() || staff) && (
          <Link href="/submit?type=listing" className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-semibold text-white dark:bg-white dark:text-black">
            List an item
          </Link>
        )}
      </div>
      {saved && (
        <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-300">
          {saved === "review" ? "Saved. Because the title, description, category or photos changed, a curator will look at it again before it's live." : "Saved."}
        </p>
      )}
      {finds.length === 0 ? (
        <p className="text-sm text-zinc-500">You haven&apos;t listed anything yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {finds.map((f) => {
            const st = listingState(f);
            const cover = f.images.find(isPhotoUrl);
            return (
              <li key={f.id} className="flex gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {cover ? <img src={cover} alt="" className="h-20 w-20 shrink-0 rounded-md object-cover" /> : <div className="h-20 w-20 shrink-0 rounded-md bg-zinc-100 dark:bg-zinc-900" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {f.status === "APPROVED" ? (
                      <Link href={href(f)} className="font-semibold hover:underline">{f.title}</Link>
                    ) : (
                      <span className="font-semibold">{f.title}</span>
                    )}
                    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${TONE[st.tone]}`}>{st.label}</span>
                  </div>
                  <p className="mt-0.5 text-sm text-zinc-500">
                    {f.priceAmount != null ? formatMoney(f.priceAmount, f.priceCurrency ?? "USD") : "No price"}
                    {f.bestOffer && " or best offer"} · listed {f.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link href={`/account/listings/${f.id}/edit`} className={btn}>Edit</Link>
                    {f.status === "APPROVED" && f.availability === "AVAILABLE" && (
                      <form action={markListingSold}>
                        <input type="hidden" name="id" value={f.id} />
                        <button className={btn}>Mark sold</button>
                      </form>
                    )}
                    {f.status === "APPROVED" && f.availability === "AVAILABLE" && (
                      <form action={takeDownListing}>
                        <input type="hidden" name="id" value={f.id} />
                        <ConfirmButton message="Take this listing off sale? Its page stays up as 'No longer available'." className={btn}>Take down</ConfirmButton>
                      </form>
                    )}
                    {f.status === "APPROVED" && f.availability !== "AVAILABLE" && (
                      <form action={markListingAvailable}>
                        <input type="hidden" name="id" value={f.id} />
                        <button className={btn}>Put back on sale</button>
                      </form>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
