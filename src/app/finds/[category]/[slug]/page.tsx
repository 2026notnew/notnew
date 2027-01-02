import { PhotoPlaceholder, SafeImg } from "@/components/SafeImg";
import { placeholderKind } from "@/lib/placeholder-kind";
import { publicKinds } from "@/lib/member-listings";
import Link from "next/link";
import { CONDITION_LABELS } from "@/lib/condition";
import { LocationLine } from "@/components/ItemLocation";
import { notFound, permanentRedirect } from "next/navigation";
import { CategoryPicker } from "@/components/CategoryPicker";
import { SuggestCategory } from "@/components/SuggestCategory";
import { categoryHrefs, categoryOptions, favoriteCategoryKeys } from "@/lib/categories-db";
import { viewerIsStaff } from "@/lib/auth";
import { isPhotoUrl } from "@/lib/photos";
import type { Metadata } from "next";
import { after } from "next/server";
import { headers } from "next/headers";
import { SignInButton } from "@clerk/nextjs";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { ancestorsOf, categoryPath, sourceLabel } from "@/lib/categories";
import { findPath, idFromSlug, topCategorySlug } from "@/lib/find-path";
import { SITE_URL, breadcrumbLd, jsonLd, metaDescription, productLd } from "@/lib/seo";
import { childLabel } from "@/lib/children";
import { setFeatured, setAvailability } from "@/lib/actions";
import { UnpublishButton } from "@/components/UnpublishButton";
import { effectiveAvailability, unavailableLine } from "@/lib/availability";
import { checkFindNow, checkFindOnView, isStaleCheck } from "@/lib/ingest/check";
import { VoteButtons } from "@/components/VoteButtons";
import { SaveFindButton } from "@/components/SaveFindButton";
import { muteFilter, savedIds } from "@/lib/prefs";
import { moreLikeThis } from "@/lib/queries";
import { layoutDiscussion, wantedFinds } from "@/lib/discussion-layout";
import { FindCard } from "@/components/FindCard";
import { getCategories } from "@/lib/categories-db";
import { CommentForm } from "@/components/CommentForm";
import { FlagButton } from "@/components/FlagButton";
import { SourceGallery } from "@/components/SourceGallery";
import { Price } from "@/components/Price";
import { PriceArrow } from "@/components/PriceArrow";
import { PriceWas } from "@/components/PriceWas";
import { formatMoney } from "@/lib/money";
import { SITE_NAME, shownName } from "@/lib/site";
import { ListingGallery } from "@/components/ListingGallery";
import { ContactSeller } from "@/components/ContactSeller";
import { SOLD_BY_SELLER, deliveryText, listedBy, listingMetaDescription } from "@/lib/member-listing-display";

async function getFind(id: string, staff: boolean) {
  return prisma.find.findFirst({
    where: { id, status: "APPROVED", ...(staff ? {} : { hasPhoto: true }), ...publicKinds(staff) },
    include: {
      submittedByUser: { select: { username: true, clerkId: true } },
      categoryRef: { select: { slug: true, label: true } },
      prices: { orderBy: { seenAt: "asc" }, select: { id: true, amount: true, currency: true, seenAt: true } },
      comments: {
        where: { approved: true, parentId: null },
        orderBy: { createdAt: "asc" },
        include: { user: { select: { username: true, clerkId: true } } },
      },
    },
  });
}

type Params = Promise<{ category: string; slug: string }>;

/** The address a find lives at; any other spelling of it (old title, other category) redirects here. */
async function canonicalPath(find: { id: string; title: string; category: string }): Promise<string> {
  return findPath(topCategorySlug(await getCategories(), find.category), find);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const id = idFromSlug((await params).slug);
  const find = id ? await getFind(id, await viewerIsStaff()) : null;
  if (!find) return { title: `Not found — ${SITE_NAME}`, robots: { index: false } };
  const path = await canonicalPath(find);
  const description = find.kind === "LISTING" ? listingMetaDescription(find.description, find.location) : metaDescription(find.description);
  const image = find.images.find(isPhotoUrl) ?? find.sourceImages.find(isPhotoUrl);
  return {
    title: `${find.title} — ${SITE_NAME}`,
    description,
    alternates: { canonical: path },
    // A staff-only preview (no photo yet) is not for the index.
    ...(find.hasPhoto ? {} : { robots: { index: false, follow: false } }),
    openGraph: { type: "website", siteName: SITE_NAME, title: find.title, description, url: path, ...(image ? { images: [image] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: find.title, description, ...(image ? { images: [image] } : {}) },
  };
}

/** A find not checked for this long is re-checked before its page is drawn. */
const STALE_VIEW_MS = 24 * 3_600_000;

export default async function FindDetailPage({ params }: { params: Params }) {
  const { category: seenCategory, slug } = await params;
  const id = idFromSlug(slug);
  const staff = await viewerIsStaff();
  let find = id ? await getFind(id, staff) : null;
  if (!find) notFound();
  const canonical = await canonicalPath(find);
  if (canonical !== `/finds/${seenCategory}/${slug}`) permanentRedirect(canonical);

  // A find nobody has checked for a day: ask the source before drawing the page, so this
  // visitor isn't the one who sees a sold item as available. Waits at most 1.5 s, people only
  // (crawlers never trigger a check, so indexing is never slowed), and any failure shows the page as is.
  if (find.availability === "AVAILABLE" && find.kind !== "LISTING" && isStaleCheck(find.sourceCheckedAt, STALE_VIEW_MS)) {
    const ua = (await headers()).get("user-agent") ?? "";
    if (ua && !/bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python-requests|headless/i.test(ua)) {
      const { state, pending } = await checkFindNow(find.id, { windowMin: STALE_VIEW_MS / 60_000, maxWaitMs: 1500 });
      after(() => pending);
      if (state === "gone") find = (await getFind(find.id, staff)) ?? find;
    }
  }

  const user = await getCurrentUser();
  const myVote = user
    ? await prisma.vote.findUnique({
        where: { findId_userId: { findId: find.id, userId: user.id } },
        select: { value: true },
      })
    : null;

  const saved = await savedIds();
  const isSaved = !!saved?.has(find.id);
  const alike = await moreLikeThis(find, await getCategories(), wantedFinds(find.comments.length), await muteFilter(find.category));

  const category = find.categoryRef;
  const catHref = await categoryHrefs();
  const [categoryOpts, favorites] = await Promise.all([categoryOptions(), favoriteCategoryKeys()]);
  const cover = find.images.find(isPhotoUrl);
  const isStaff = user?.role === "ADMIN" || user?.role === "MODERATOR";
  const avail = effectiveAvailability(find);
  const unavailable = avail !== "AVAILABLE";
  const isListing = find.kind === "LISTING";
  const seenOn = sourceLabel(find.sourceSite, find.sourceName, find.url);

  // Once the page is sent, ask the source whether the listing is still up
  // (throttled per find inside); the next view shows the answer.
  const findId = find.id;
  if (!unavailable && !isListing) after(() => checkFindOnView(findId));

  const tree = await getCategories();
  const photos = [...find.images, ...find.sourceImages].filter(isPhotoUrl);
  const crumbs = [
    { name: SITE_NAME, url: SITE_URL },
    ...[...ancestorsOf(tree, find.category), ...(category ? tree.filter((c) => c.key === find.category) : [])].map((c) => ({
      name: c.label,
      url: `${SITE_URL}${categoryPath(tree, c.key)}`,
    })),
    { name: find.title, url: `${SITE_URL}${canonical}` },
  ];
  const ld = [
    productLd({
      url: `${SITE_URL}${canonical}`,
      title: find.title,
      description: find.description,
      images: photos,
      priceAmount: find.priceAmount,
      priceCurrency: find.priceCurrency,
      condition: find.condition,
      available: !unavailable,
      sellerName: isListing ? find.submittedByUser.username : seenOn,
      member: isListing,
    }),
    breadcrumbLd(crumbs),
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      {ld.map((d, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(d) }} />
      ))}
      <div className="mb-4 text-sm text-zinc-500">
        {category && (
          <Link href={catHref(category.slug)} className="hover:underline">
            {category.label}
          </Link>
        )}
        {find.subcategories.map((s) => (
          <Link key={s} href={catHref(s)} className="hover:underline">
            {" "}
            · {childLabel(s)}
          </Link>
        ))}
        {find.eraTag && <span> · {find.eraTag}</span>}
        {find.condition !== "UNKNOWN" && <span> · Condition: {CONDITION_LABELS[find.condition]}</span>}
      </div>

      <h1 className="text-3xl font-black tracking-tight">{find.title}</h1>

      {unavailable && (
        <div className="mt-3 rounded-md bg-zinc-900 px-3 py-2 text-sm font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
          {isListing && avail === "SOLD" ? SOLD_BY_SELLER : unavailableLine(avail, seenOn, find.sourceGoneReason)}{" "}
          <span className="font-normal opacity-80">
            We keep the listing here as a record.
          </span>
        </div>
      )}

      {isStaff && !find.hasPhoto && (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <strong>No photo.</strong> Hidden from everyone but moderators and admins until it has one.{" "}
          <Link href={`/admin/finds/${find.id}/edit`} className="font-semibold underline">
            Add a photo
          </Link>
        </div>
      )}

      {isStaff && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          <span className="font-semibold text-zinc-500">Staff:</span>
          <CategoryPicker item={`f:${find.id}`} current={find.category} options={categoryOpts} favorites={favorites} />
          <Link
            href={`/admin/finds/${find.id}/edit`}
            className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Edit
          </Link>
          <form action={setFeatured}>
            <input type="hidden" name="id" value={find.id} />
            <input
              type="hidden"
              name="featured"
              value={find.featured ? "false" : "true"}
            />
            <button className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
              {find.featured ? "Unfeature" : "Feature"}
            </button>
          </form>
          <UnpublishButton
            id={find.id}
            className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          />

          <span className="mx-1 text-zinc-300 dark:text-zinc-700">|</span>

          {find.availability !== "SOLD" && (
            <form action={setAvailability}>
              <input type="hidden" name="id" value={find.id} />
              <input type="hidden" name="availability" value="SOLD" />
              <button className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Mark sold
              </button>
            </form>
          )}
          {find.availability !== "EXPIRED" && (
            <form action={setAvailability}>
              <input type="hidden" name="id" value={find.id} />
              <input type="hidden" name="availability" value="EXPIRED" />
              <button className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Mark unavailable
              </button>
            </form>
          )}
          {find.availability !== "AVAILABLE" && (
            <form action={setAvailability}>
              <input type="hidden" name="id" value={find.id} />
              <input type="hidden" name="availability" value="AVAILABLE" />
              <button className="rounded border border-zinc-300 px-2 py-1 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Mark available
              </button>
            </form>
          )}

          <Link
            href="/admin"
            className="text-zinc-500 underline-offset-2 hover:underline"
          >
            Open moderation →
          </Link>
        </div>
      )}

      {isListing && (
        <ListingGallery photos={find.images.filter(isPhotoUrl)} title={find.title} badge={unavailable ? (avail === "SOLD" ? "Too Late" : "No longer available") : null} />
      )}
      {!isListing && (
      <div className="relative mt-4 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
        {cover ? (
          // Never wider than the photo itself: a small one sits framed on the mat instead of stretching.
          <SafeImg src={cover} alt={find.title} kind={placeholderKind(seenCategory)} variant="hero" className="mx-auto block h-auto max-h-[80vh] w-auto max-w-full" />
        ) : (
          <PhotoPlaceholder kind={placeholderKind(seenCategory)} variant="hero" label={find.title} />
        )}
        {/* Same badge as the cards, but the photo stays in full color here. */}
        {unavailable && (
          <span className="absolute left-3 top-3 rounded bg-zinc-900/85 px-3 py-1 text-sm font-semibold uppercase tracking-wide text-white">
            {avail === "SOLD" ? "Too Late" : "No longer available"}
          </span>
        )}
      </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-2xl font-bold">
            <Price find={find} empty="Price on listing" askedClassName="text-base font-normal text-zinc-500" />
            <PriceWas find={find} className="text-base" />
            {isListing && find.bestOffer && <span className="ml-2 text-base font-normal text-zinc-500">or best offer</span>}
          </p>
          {find.prices.length > 1 && (
            <details className="mb-1 text-sm text-zinc-500">
              <summary className="cursor-pointer select-none">Price history</summary>
              <ul className="mt-1 space-y-0.5">
                {find.prices.map((p) => (
                  <li key={p.id}>
                    {p.seenAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}: {formatMoney(p.amount, p.currency)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <PriceArrow findId={find.id} detail />
          <LocationLine find={find} />
          {isListing ? (
            <p className="mb-2 text-sm text-zinc-500">
              {listedBy(shownName(find.submittedByUser))}
              {deliveryText(find.delivery) && <> · {deliveryText(find.delivery)}</>}
            </p>
          ) : (
            <p className="mb-2 text-sm text-zinc-500">
              Seen on {seenOn} · submitted by{" "}
              {shownName(find.submittedByUser)}
            </p>
          )}
          {find.relistedAt && !unavailable && (
            <p className="mb-2 text-xs text-zinc-500">
              The seller relisted this on {seenOn}; the link goes to the
              new posting.
            </p>
          )}
          <VoteButtons
            findId={find.id}
            initialScore={find.score}
            initialUserVote={myVote?.value ?? 0}
            canVote={!!user}
          />
          {user && (
            <p className="mt-2 text-lg">
              <SaveFindButton
                findId={find.id}
                saved={isSaved}
                withLabel
              />
            </p>
          )}
        </div>
        {isListing && user?.id !== find.submittedBy && !unavailable && (
          <ContactSeller findId={find.id} signedIn={!!user} sellerName={shownName(find.submittedByUser)} />
        )}
        {find.url && (
        <a
          href={`/go/${find.id}`}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          View original listing →
        </a>
        )}
      </div>

      <p className="mt-6 whitespace-pre-line leading-relaxed text-zinc-700 dark:text-zinc-300">
        {find.description}
      </p>

      {!isListing && find.sourceImages.length > 0 && (
        <SourceGallery images={find.sourceImages} />
      )}

      <div className="mt-6 flex flex-col items-start gap-2">
        <FlagButton findId={find.id} canFlag={!!user} listing={find.kind === "LISTING"} />
        {user && <SuggestCategory findId={find.id} current={find.category} options={categoryOpts} favorites={favorites} />}
      </div>

      <section className="mt-12 border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="mb-4 text-lg font-bold">
          Discussion ({find.comments.length})
        </h2>

        <div className="mb-6">
          {user ? (
            <>
              <CommentForm findId={find.id} />
              <p className="mt-1 text-xs text-zinc-500">
                Commenting as {user.username} ·{" "}
                <Link href="/account#username" className="underline">
                  change
                </Link>
              </p>
            </>
          ) : (
            <SignInButton mode="modal">
              <button className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Sign in to comment
              </button>
            </SignInButton>
          )}
        </div>

        {find.comments.length === 0 && (
          <p className="text-sm text-zinc-500">
            No comments yet. Be the first.
          </p>
        )}
      </section>

      {layoutDiscussion(find.comments, alike).map((block, i) =>
        block.kind === "comments" ? (
          <ul key={i} className="mt-4 flex flex-col gap-4">
            {block.items.map((c) => (
              <li
                key={c.id}
                className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
              >
                <p className="text-sm font-semibold">{shownName(c.user)}</p>
                <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        ) : block.kind === "strip" ? (
          // Between comments: a tinted band, so it reads as separate from the discussion.
          <aside key={i} className="mt-4 rounded-lg bg-zinc-100 p-3 dark:bg-zinc-900">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">More like this</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {block.items.map((f) => (
                <FindCard key={f.id} find={f} saved={saved?.has(f.id)} />
              ))}
            </div>
          </aside>
        ) : (
          <section key={i} className="mt-12 border-t border-zinc-200 pt-6 dark:border-zinc-800">
            <h2 className="mb-4 text-lg font-bold">More like this</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {block.items.map((f) => (
                <FindCard key={f.id} find={f} saved={saved?.has(f.id)} />
              ))}
            </div>
          </section>
        ),
      )}
    </main>
  );
}
