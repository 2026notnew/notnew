import Link from "next/link";
import { CONDITION_LABELS } from "@/lib/condition";
import { LocationLine } from "@/components/ItemLocation";
import { notFound } from "next/navigation";
import { CategoryPicker } from "@/components/CategoryPicker";
import { SuggestCategory } from "@/components/SuggestCategory";
import { categoryHrefs, categoryOptions, favoriteCategoryKeys } from "@/lib/categories-db";
import { viewerIsStaff } from "@/lib/auth";
import { isPhotoUrl } from "@/lib/photos";
import type { Metadata } from "next";
import { after } from "next/server";
import { SignInButton } from "@clerk/nextjs";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { sourceLabel } from "@/lib/categories";
import { childLabel } from "@/lib/children";
import { setFeatured, setAvailability } from "@/lib/actions";
import { UnpublishButton } from "@/components/UnpublishButton";
import { effectiveAvailability, unavailableLine } from "@/lib/availability";
import { checkFindOnView } from "@/lib/ingest/check";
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

async function getFind(id: string, staff: boolean) {
  return prisma.find.findFirst({
    where: { id, status: "APPROVED", ...(staff ? {} : { hasPhoto: true }) },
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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const find = await getFind(id, await viewerIsStaff());
  if (!find) return { title: `Not found — ${SITE_NAME}` };
  return { title: `${find.title} — ${SITE_NAME}`, description: find.description };
}

export default async function FindDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const find = await getFind(id, await viewerIsStaff());
  if (!find) notFound();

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
  const seenOn = sourceLabel(find.sourceSite, find.sourceName, find.url);

  // Once the page is sent, ask the source whether the listing is still up
  // (throttled per find inside); the next view shows the answer.
  const findId = find.id;
  if (!unavailable) after(() => checkFindOnView(findId));

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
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
          {unavailableLine(avail, seenOn, find.sourceGoneReason)}{" "}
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

      <div className="relative mt-4 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
        {cover ? (
          // Never wider than the photo itself: a small one sits framed on the mat instead of stretching.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt={find.title} className="mx-auto block h-auto max-h-[80vh] w-auto max-w-full" />
        ) : (
          <div className="flex aspect-[16/9] items-center justify-center text-zinc-400">
            No image yet
          </div>
        )}
        {/* Same badge as the cards, but the photo stays in full color here. */}
        {unavailable && (
          <span className="absolute left-3 top-3 rounded bg-zinc-900/85 px-3 py-1 text-sm font-semibold uppercase tracking-wide text-white">
            {avail === "SOLD" ? "Too Late" : "No longer available"}
          </span>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-2xl font-bold">
            <Price find={find} empty="Price on listing" askedClassName="text-base font-normal text-zinc-500" />
            <PriceWas find={find} className="text-base" />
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
          <p className="mb-2 text-sm text-zinc-500">
            Seen on {seenOn} · submitted by{" "}
            {shownName(find.submittedByUser)}
          </p>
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
        <a
          href={`/go/${find.id}`}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          View original listing →
        </a>
      </div>

      <p className="mt-6 whitespace-pre-line leading-relaxed text-zinc-700 dark:text-zinc-300">
        {find.description}
      </p>

      {find.sourceImages.length > 0 && (
        <SourceGallery images={find.sourceImages} />
      )}

      <div className="mt-6 flex flex-col items-start gap-2">
        <FlagButton findId={find.id} canFlag={!!user} />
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
