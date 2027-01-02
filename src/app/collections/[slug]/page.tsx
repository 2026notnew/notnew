import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollectionPrefButtons } from "@/components/CollectionPrefButtons";
import { FindCard } from "@/components/FindCard";
import { findHrefs } from "@/lib/categories-db";
import { COLLECTIONS, collectionBySlug, collectionPath } from "@/lib/collections";
import { collectionPrefs } from "@/lib/collection-prefs";
import { getCollection } from "@/lib/collections-db";
import { SITE_URL, breadcrumbLd, jsonLd } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

// Lists come from a 10-minute cache (collections-db.ts); the page itself stays dynamic for the header's sign-in state.
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = collectionBySlug((await params).slug);
  if (!c) return { title: `Not found — ${SITE_NAME}` };
  const title = `${c.label} — ${SITE_NAME}`;
  return {
    title,
    description: c.meta,
    alternates: { canonical: collectionPath(c) },
    openGraph: { type: "website", siteName: SITE_NAME, title, description: c.meta, url: collectionPath(c) },
  };
}

export default async function CollectionPage({ params }: { params: Params }) {
  const c = collectionBySlug((await params).slug);
  if (!c) notFound();
  const [{ finds, thin }, href, prefs] = await Promise.all([getCollection(c), findHrefs(), collectionPrefs()]);
  const ld = [
    breadcrumbLd([
      { name: "Home", url: SITE_URL },
      { name: "Categories", url: `${SITE_URL}/categories` },
      { name: c.label, url: `${SITE_URL}${collectionPath(c)}` },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: c.label,
      description: c.meta,
      url: `${SITE_URL}${collectionPath(c)}`,
      mainEntity: {
        "@type": "ItemList",
        itemListElement: finds.map((f, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}${href(f)}` })),
      },
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      {ld.map((d, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(d) }} />
      ))}
      <h1 className="flex items-center gap-2 text-3xl font-black tracking-tight">
        {c.label}
        <CollectionPrefButtons slug={c.slug} label={c.label} favorite={prefs.favorites.includes(c.slug)} muted={prefs.muted.includes(c.slug)} signedIn={prefs.signedIn} />
      </h1>
      {prefs.muted.includes(c.slug) && <p className="mt-1 text-xs text-zinc-500">Muted: dimmed in your Categories menu. The finds themselves are unaffected.</p>}
      <p className="mt-1 max-w-2xl text-zinc-600 dark:text-zinc-400">{c.blurb}</p>
      <nav className="mt-4 mb-6 flex flex-wrap gap-2" aria-label="Collections">
        {COLLECTIONS.map((o) => (
          <Link
            key={o.slug}
            href={collectionPath(o)}
            className={`rounded-full border px-3 py-1 text-sm ${o.slug === c.slug ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}
          >
            {o.label}
          </Link>
        ))}
      </nav>
      {thin && c.thin && <p className="mb-4 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">{c.thin}</p>}
      {finds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 py-20 text-center text-zinc-500 dark:border-zinc-700">Nothing here yet.</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {finds.map((f) => (
            <FindCard key={f.id} find={f} />
          ))}
        </div>
      )}
    </main>
  );
}
