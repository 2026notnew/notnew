import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { CategoryMenu } from "@/components/CategoryMenu";
import { isStaff } from "@/lib/admin";
import { favoriteCategoryKeys, getCategories } from "@/lib/categories-db";
import { collectionPrefs } from "@/lib/collection-prefs";
import { pathLabel } from "@/lib/categories";
import { splitFavorites } from "@/lib/favorites";
import { SITE_NAME } from "@/lib/site";
import { getCurrentUser } from "@/lib/auth";
import { memberListingsEnabled } from "@/lib/member-listings";
import { unreadCount } from "@/lib/messaging/queries";

export async function SiteHeader() {
  const staff = await isStaff();
  const me = memberListingsEnabled() || staff ? await getCurrentUser() : null;
  const unread = me ? await unreadCount(me.id) : 0;
  const all = await getCategories();
  const top = all.filter((c) => !c.parentKey);
  const { favorites } = splitFavorites(all, await favoriteCategoryKeys());
  const cp = await collectionPrefs();

  return (
    <header className="sticky top-0 z-50 border-b border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-800 dark:bg-black/90">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-5">
          <Link href="/" className="text-xl font-black tracking-tight">
            {SITE_NAME}
          </Link>
          <CategoryMenu
            categories={top.map((c) => ({ slug: c.slug, label: c.label }))}
            favorites={favorites.map((c) => ({ slug: c.slug, label: pathLabel(all, c.key) }))}
            favoriteCollections={cp.favorites}
            mutedCollections={cp.muted}
          />
        </div>

        <div className="flex items-center gap-3">
          <form action="/search" method="get" role="search" className="hidden sm:block">
            <input
              type="search"
              name="q"
              placeholder="Search finds"
              aria-label="Search finds"
              className="w-40 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm focus:w-56 transition-all dark:border-zinc-700 dark:bg-zinc-950"
            />
          </form>
          <Link href="/search" className="text-sm font-medium text-zinc-600 hover:text-zinc-900 sm:hidden dark:text-zinc-400" aria-label="Search">
            Search
          </Link>
          <Show when="signed-in">
            {staff && (
              <Link
                href="/admin"
                className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Moderation
              </Link>
            )}
            <Link
              href="/submit"
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
            >
              Submit a Find
            </Link>
            {me && (
              <Link href="/account/messages" className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
                Messages
                {unread > 0 && <span className="ml-1 rounded-full bg-sky-700 px-1.5 py-0.5 text-xs font-semibold text-white">{unread}</span>}
              </Link>
            )}
            <Link
              href="/account"
              className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Account
            </Link>
            <UserButton />
          </Show>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
                Sign in
              </button>
            </SignInButton>
          </Show>
        </div>
      </div>
    </header>
  );
}
