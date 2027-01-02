import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { shownName } from "@/lib/site";
import { CategorySelect } from "@/components/CategorySelect";
import { CategoryPicker } from "@/components/CategoryPicker";
import { categoryOptions, favoriteCategoryKeys, categoryMaps } from "@/lib/categories-db";
import { resolveFlagWithCategory } from "@/lib/category-actions";
import { prisma } from "@/lib/prisma";
import {
  approveFind,
  rejectFind,
  rejectPendingFinds,
  resolveFlag,
  setFeatured,
  unpublishFind,
  deleteFind,
} from "@/lib/actions";
import { sourceLabel } from "@/lib/categories";
import { ConfirmButton } from "@/components/ConfirmButton";
import { ConditionSelect } from "@/components/ConditionSelect";
import { SafeImg } from "@/components/SafeImg";

/** How many items the moderation overview shows per section before linking to the full list. */
export const OVERVIEW_LIMIT = 10;
/** Page size on the moderation sub pages. */
export const PAGE_SIZE = 25;

const FLAG_LABELS: Record<string, string> = {
  ALREADY_SOLD: "Already sold",
  NOT_VINTAGE: "Not vintage",
  UNDER_100: "Under $100",
  SPAM: "Spam",
  WRONG_CATEGORY: "Wrong category",
  BROKEN_LINK: "Broken link",
  OTHER: "Other",
  SCAM: "Looks like a scam",
  PROHIBITED: "Not allowed here",
};

const btn =
  "rounded-md border border-zinc-300 px-3 py-1.5 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";

const findUser = { submittedByUser: { select: { username: true, clerkId: true } } } as const;

/** Parse ?page= into a 1-based page number. */
export function pageNumber(raw: string | undefined): number {
  return Math.max(1, Math.floor(Number(raw)) || 1);
}

// ---------- data ----------

export function pendingFinds(take: number, skip = 0) {
  return prisma.find.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    include: findUser,
    take,
    skip,
  });
}

export function openFlags(take: number, skip = 0) {
  return prisma.flag.findMany({
    where: { status: "OPEN" },
    orderBy: { createdAt: "asc" },
    include: {
      find: { select: { id: true, title: true, category: true } },
      user: { select: { username: true } },
    },
    take,
    skip,
  });
}

export function publishedWhere(q?: string): Prisma.FindWhereInput {
  return {
    status: "APPROVED",
    ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
  };
}

export function publishedFinds(where: Prisma.FindWhereInput, take: number, skip = 0) {
  return prisma.find.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: findUser,
    take,
    skip,
  });
}

type PendingFind = Awaited<ReturnType<typeof pendingFinds>>[number];
type OpenFlag = Awaited<ReturnType<typeof openFlags>>[number];
type PublishedFind = Awaited<ReturnType<typeof publishedFinds>>[number];

// ---------- UI ----------

/** A submitted find the spam check flagged, with the rules it tripped. */
function SpamBadge({ reason, block = false }: { reason: string; block?: boolean }) {
  return block ? (
    <p className="mt-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200" title="Flagged by the spam check">
      <strong className="font-bold uppercase tracking-wide">Possible spam</strong> · {reason}
    </p>
  ) : (
    <span className="mt-0.5 inline-block rounded bg-amber-100 px-1 text-[10px] font-bold uppercase text-amber-900 dark:bg-amber-950 dark:text-amber-200" title={reason}>
      Spam? {reason.split(":")[0]}
    </span>
  );
}

export function SubPageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-6">
      <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
        ← Moderation
      </Link>
      <h1 className="mt-1 text-3xl font-black tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
    </header>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
      {children}
    </p>
  );
}

export function Pager({ page, total, href }: { page: number; total: number; href: (n: number) => string }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return null;
  return (
    <nav className="mt-6 flex items-center justify-center gap-3 text-sm">
      {page > 1 && (
        <Link href={href(page - 1)} className="hover:underline">
          ← Prev
        </Link>
      )}
      <span className="text-zinc-500">
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link href={href(page + 1)} className="hover:underline">
          Next →
        </Link>
      )}
    </nav>
  );
}

/** The photo a reviewer should see: the stored one, else the source's. A 1x1 data: placeholder is no photo. */
function coverPhoto(find: { images: string[]; sourceImages: string[] }): string | null {
  const url = find.images[0] ?? find.sourceImages[0];
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function PendingThumb({ find, size }: { find: PendingFind; size: "card" | "row" }) {
  const src = coverPhoto(find);
  const box = size === "card" ? "h-28 w-28" : "h-10 w-10";
  if (!src) {
    return (
      <span className={`${box} flex shrink-0 items-center justify-center rounded-md bg-zinc-100 text-center text-[10px] leading-tight text-zinc-400 dark:bg-zinc-900`}>
        no photo
      </span>
    );
  }
  return (
    <a href={find.url ?? `/finds/${find.id}`} target="_blank" rel="noopener noreferrer nofollow" className={`${box} block shrink-0 overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-900`}>
      <SafeImg src={src} alt={find.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
    </a>
  );
}

export async function PendingList({ finds }: { finds: PendingFind[] }) {
  const { byKey } = await categoryMaps();
  return (
    <ul className="flex flex-col gap-4">
      {finds.map((find) => {
        const category = byKey.get(find.category);
        return (
          <li key={find.id} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="flex gap-4">
            <PendingThumb find={find} size="card" />
            <div className="min-w-0">
              <h3 className="font-semibold">{find.title}</h3>
              {find.holdReason && <SpamBadge reason={find.holdReason} block />}
              <p className="mt-0.5 text-xs text-zinc-500">
                {category?.label} · {sourceLabel(find.sourceSite, find.sourceName)} ·{" "}
                {find.price ? `$${find.price}` : "no price"} · by {shownName(find.submittedByUser)}
              </p>
              {find.description && (
                <p className="mt-2 line-clamp-3 text-sm text-zinc-600 dark:text-zinc-400">{find.description}</p>
              )}
              <a
                href={find.url ?? `/finds/${find.id}`}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="mt-2 inline-block max-w-full truncate text-xs text-blue-600 hover:underline dark:text-blue-400"
              >
                {find.url}
              </a>
            </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <form action={approveFind} className="flex items-center gap-2">
                <input type="hidden" name="id" value={find.id} />
                <ConditionSelect
                  defaultValue={find.condition}
                  ariaLabel="Condition"
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                />
                <label className="flex items-center gap-1 text-xs text-zinc-500">
                  <input type="checkbox" name="featured" />
                  Feature
                </label>
                <button className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-500">
                  Approve
                </button>
              </form>
              <form action={rejectFind}>
                <input type="hidden" name="id" value={find.id} />
                <button className={`${btn} text-sm text-zinc-700 dark:text-zinc-300`}>Reject</button>
              </form>
              <Link href={`/admin/finds/${find.id}/edit`} className={`${btn} text-sm`}>
                Edit
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Pending as one dense row per find, for skimming a long queue. */
export async function PendingRows({ finds }: { finds: PendingFind[] }) {
  const { byKey } = await categoryMaps();
  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {finds.map((find) => (
        <li key={find.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <PendingThumb find={find} size="row" />
          <div className="min-w-0 flex-1">
            <a
              href={find.url ?? `/finds/${find.id}`}
              target="_blank"
              rel="noopener noreferrer nofollow"
              title={find.description ?? undefined}
              className="block truncate text-sm font-medium hover:underline"
            >
              {find.title}
            </a>
            {find.holdReason && <SpamBadge reason={find.holdReason} />}
            <p className="truncate text-xs text-zinc-500">
              {byKey.get(find.category)?.label} · {sourceLabel(find.sourceSite, find.sourceName)} ·{" "}
              {find.price ? `$${find.price}` : "no price"} · by {shownName(find.submittedByUser)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <form action={approveFind}>
              <input type="hidden" name="id" value={find.id} />
              <button className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-500">
                Approve
              </button>
            </form>
            <form action={rejectFind}>
              <input type="hidden" name="id" value={find.id} />
              <button className={`${btn} px-2.5 py-1 text-xs text-zinc-700 dark:text-zinc-300`}>Reject</button>
            </form>
            <Link href={`/admin/finds/${find.id}/edit`} className={`${btn} px-2.5 py-1 text-xs`}>
              Edit
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

export type PendingView = "card" | "list";

/** View toggle and Reject all, above the pending finds. */
export function PendingToolbar({
  finds,
  view,
  href,
}: {
  finds: { id: string }[];
  view: PendingView;
  href: (v: PendingView) => string;
}) {
  const tab = (v: PendingView, label: string) => (
    <Link
      href={href(v)}
      aria-current={view === v ? "page" : undefined}
      className={`px-3 py-1.5 font-semibold ${
        view === v ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="flex overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700">
        {tab("card", "Cards")}
        {tab("list", "List")}
      </div>
      {finds.length > 0 && (
        <form action={rejectPendingFinds}>
          {finds.map((f) => (
            <input key={f.id} type="hidden" name="id" value={f.id} />
          ))}
          <ConfirmButton
            message={`Reject all ${finds.length} finds on this page? They leave the queue and are not published.`}
            className="rounded-md border border-red-300 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          >
            Reject all {finds.length} on this page
          </ConfirmButton>
        </form>
      )}
    </div>
  );
}

export async function FlagList({ flags }: { flags: OpenFlag[] }) {
  const [options, favorites] = await Promise.all([categoryOptions(), favoriteCategoryKeys()]);
  return (
    <ul className="flex flex-col gap-3">
      {flags.map((flag) => (
        <li
          key={flag.id}
          className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
        >
          <div className="min-w-0 text-sm">
            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {FLAG_LABELS[flag.reason]}
            </span>{" "}
            on{" "}
            <Link href={`/finds/${flag.find.id}`} className="font-medium hover:underline">
              {flag.find.title}
            </Link>
            <span className="text-zinc-500"> · by {flag.user.username}</span>
            {flag.notes && <p className="mt-1 text-zinc-600 dark:text-zinc-400">“{flag.notes}”</p>}
          </div>
          {flag.reason === "WRONG_CATEGORY" ? (
            <form action={resolveFlagWithCategory} className="flex shrink-0 items-center gap-1">
              <input type="hidden" name="id" value={flag.id} />
              <CategorySelect
                name="to"
                defaultValue={flag.find.category}
                ariaLabel="Move to"
                options={options}
                favorites={favorites}
                labels={{
                  [flag.find.category]: `Keep in ${options.find((o) => o.key === flag.find.category)?.label ?? flag.find.category}`,
                }}
                className="w-[12rem] max-w-[12rem] rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button className={`${btn} text-xs`}>Resolve</button>
            </form>
          ) : (
            <div className="flex shrink-0 flex-col items-end gap-1">
              <CategoryPicker item={`f:${flag.find.id}`} current={flag.find.category} options={options} favorites={favorites} />
              <form action={resolveFlag}>
                <input type="hidden" name="id" value={flag.id} />
                <button className={`${btn} text-xs`}>Resolve</button>
              </form>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export async function PublishedList({ finds }: { finds: PublishedFind[] }) {
  const { byKey } = await categoryMaps();
  return (
    <ul className="flex flex-col gap-3">
      {finds.map((find) => {
        const category = byKey.get(find.category);
        return (
          <li
            key={find.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
          >
            <div className="min-w-0">
              <Link href={`/finds/${find.id}`} className="font-medium hover:underline">
                {find.title}
              </Link>
              {find.featured && (
                <span className="ml-2 rounded bg-amber-500 px-1.5 py-0.5 text-xs font-semibold text-black">Featured</span>
              )}
              <p className="mt-0.5 text-xs text-zinc-500">
                {category?.label} · {sourceLabel(find.sourceSite, find.sourceName)} · ▲ {find.score} · by{" "}
                {shownName(find.submittedByUser)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/admin/finds/${find.id}/edit`} className={`${btn} text-xs`}>
                Edit
              </Link>
              <form action={setFeatured}>
                <input type="hidden" name="id" value={find.id} />
                <input type="hidden" name="featured" value={find.featured ? "false" : "true"} />
                <button className={`${btn} text-xs`}>{find.featured ? "Unfeature" : "Feature"}</button>
              </form>
              <form action={unpublishFind}>
                <input type="hidden" name="id" value={find.id} />
                <button className={`${btn} text-xs`}>Unpublish</button>
              </form>
              <form action={deleteFind}>
                <input type="hidden" name="id" value={find.id} />
                <ConfirmButton
                  message={`Permanently delete “${find.title}”? This removes its comments, votes, flags, and images and cannot be undone.`}
                  className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                >
                  Delete
                </ConfirmButton>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
