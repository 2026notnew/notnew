import type { Metadata } from "next";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { prisma } from "@/lib/prisma";
import { getRates, getViewer } from "@/lib/fx";
import { getAccount } from "@/lib/prefs";
import { savePreferences, saveUsername } from "@/lib/pref-actions";
import { unfollowSearch } from "@/lib/follow-actions";
import { USERNAME_MAX, USERNAME_MESSAGES } from "@/lib/username";
import { syncUsernameFromClerk } from "@/lib/auth";
import { getCategories } from "@/lib/categories-db";
import { categoryPath, pathLabel } from "@/lib/categories";
import { RADII, unitFor } from "@/lib/search";
import { findCardSelect } from "@/lib/queries";
import { liveFirst } from "@/lib/availability";
import { FindCard } from "@/components/FindCard";
import { MuteButton } from "@/components/MuteButton";
import { SITE_NAME } from "@/lib/site";
import { memberListingsEnabled } from "@/lib/member-listings";
import { saveMessageEmail } from "@/lib/message-actions";

export const metadata: Metadata = { title: `Account — ${SITE_NAME}` };
export const dynamic = "force-dynamic";

const FIRST = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF"];
const field = "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";
const heading = "mb-3 text-sm font-bold uppercase tracking-wider text-zinc-500";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; place?: string; nameSaved?: string; nameError?: string; name?: string }> }) {
  const [sp, account] = await Promise.all([searchParams, getAccount()]);
  if (!account) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="mb-4 text-zinc-600 dark:text-zinc-400">Sign in to keep your settings, saved finds and muted categories.</p>
        <SignInButton mode="modal">
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-black">Sign in</button>
        </SignInButton>
      </main>
    );
  }
  const { pref } = account;
  // Someone may have changed their username in the Clerk profile window; keep comments in step.
  const user = await syncUsernameFromClerk(account.user);
  const [rates, viewer, all, saved] = await Promise.all([
    getRates(),
    getViewer(),
    getCategories(),
    prisma.savedFind.findMany({
      where: { userId: user.id, find: { status: "APPROVED" } },
      orderBy: { createdAt: "desc" },
      select: { find: { select: findCardSelect } },
    }),
  ]);
  const currencies = [...FIRST.filter((c) => rates[c]), ...Object.keys(rates).filter((c) => !FIRST.includes(c)).sort()];
  const autoUnit = unitFor(viewer.country);
  const finds = liveFirst(saved.map((s) => s.find));
  const followed = await prisma.followedSearch.findMany({ where: { userId: account.user.id }, orderBy: { createdAt: "desc" }, select: { id: true, query: true, label: true } });

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-1 text-3xl font-black tracking-tight">Account</h1>
      <p className="mb-8 text-sm text-zinc-500">
        Signed in as {user.username}. These follow you to any device you sign in on.
        {(memberListingsEnabled() || user.role === "ADMIN" || user.role === "MODERATOR") && (
          <>
            {" "}
            <Link href="/account/listings" className="font-semibold underline">My listings</Link>
            {" · "}
            <Link href="/account/messages" className="font-semibold underline">Messages</Link>
          </>
        )}
      </p>

      <section id="username" className="mb-12 max-w-2xl scroll-mt-20">
        <h2 className={heading}>Username</h2>
        {sp.nameSaved && (
          <p className="mb-3 text-sm text-green-700 dark:text-green-400">
            {sp.nameSaved === "display" ? "Saved as your name on comments. Signing in with it isn't switched on yet." : "Username saved."}
          </p>
        )}
        {sp.nameError && <p className="mb-3 text-sm text-red-700 dark:text-red-400">{USERNAME_MESSAGES[sp.nameError] ?? USERNAME_MESSAGES.clerk}</p>}
        <form action={saveUsername} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Shown on your comments
            <input
              name="username"
              defaultValue={sp.nameError ? (sp.name ?? "") : user.username}
              required
              minLength={4}
              maxLength={USERNAME_MAX}
              pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className={`${field} w-64`}
            />
          </label>
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
            Save username
          </button>
        </form>
        <p className="mt-2 text-xs text-zinc-500">
          4 to {USERNAME_MAX} letters, numbers, - or _. You can also sign in with it instead of your email.
        </p>
      </section>

      {(memberListingsEnabled() || user.role === "ADMIN" || user.role === "MODERATOR") && (
        <section className="mb-12 max-w-2xl">
          <h2 className={heading}>Messages</h2>
          <form action={saveMessageEmail} className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="emailMessages" defaultChecked={pref?.emailMessages ?? true} className="h-4 w-4" />
              Email me when someone writes about a listing
            </label>
            <p className="text-xs text-zinc-500">Messages always arrive in your Messages page. The email shows the message but never anyone&apos;s address.</p>
            <button className="w-fit rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Save</button>
          </form>
        </section>
      )}

      <section className="mb-12 max-w-2xl">
        <h2 className={heading}>Preferences</h2>
        {sp.saved && <p className="mb-3 text-sm text-green-700 dark:text-green-400">Saved.</p>}
        {sp.error && (
          <p className="mb-3 text-sm text-red-700 dark:text-red-400">
            {sp.error === "place"
              ? `Couldn't find “${sp.place ?? ""}” on the map. Try a town name or a full post code. Everything else was saved.`
              : "The place lookup didn't answer just now; try again in a moment. Everything else was saved."}
          </p>
        )}
        <form action={savePreferences} className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Prices in
            <select name="currency" defaultValue={pref?.currency ?? ""} className={field}>
              <option value="">Automatic (from your browser)</option>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Distances in
            <select name="units" defaultValue={pref?.units ?? ""} className={field}>
              <option value="">Automatic ({autoUnit === "mi" ? "miles" : "kilometres"})</option>
              <option value="mi">Miles</option>
              <option value="km">Kilometres</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Home town or post code
            <input name="homePlace" defaultValue={sp.place ?? pref?.homePlace ?? ""} placeholder="e.g. Oakland, 94110, Leeds or SK11 6AA" className={field} />
            {pref?.homeLabel && !sp.place && (
              <span className="text-xs font-normal text-zinc-500">On the map as {pref.homeLabel.split(", ").slice(0, 3).join(", ")}</span>
            )}
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Usual distance
            <select name="radius" defaultValue={String(pref?.radius ?? 50)} className={field}>
              {RADII.map((r) => (
                <option key={r} value={r}>
                  {r} {pref?.units === "km" || pref?.units === "mi" ? pref.units : autoUnit}
                </option>
              ))}
            </select>
          </label>
          <label id="email" className="flex scroll-mt-20 flex-col gap-1 text-sm font-medium sm:col-span-2">
            Email me new finds
            <select name="alertFrequency" defaultValue={pref?.alertFrequency ?? "OFF"} className={`${field} sm:max-w-xs`}>
              <option value="OFF">Off</option>
              <option value="DAILY">Daily, in the evening</option>
              <option value="WEEKLY">Weekly, on Sundays</option>
            </select>
            <span className="text-xs font-normal text-zinc-500">
              New finds in the categories you star, plus a heads-up when a find you saved is about to end or has sold. To {user.email}; nothing is sent on days with nothing new.
            </span>
          </label>
          <p className="text-xs text-zinc-500 sm:col-span-2">
            Home and distance fill in “Within … of …” on{" "}
            <Link href="/search" className="underline">
              Search
            </Link>
            ; you can change them there for any one search.
          </p>
          <div className="sm:col-span-2">
            <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
              Save preferences
            </button>
          </div>
        </form>
      </section>

      <section className="mb-12">
        <h2 className={heading}>Saved finds{finds.length > 0 && ` (${finds.length})`}</h2>
        {finds.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing saved yet. Tap ♡ on any find to keep it here.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {finds.map((find) => (
              <FindCard key={find.id} find={find} saved />
            ))}
          </div>
        )}
      </section>

      <section id="followed" className="mb-10 max-w-2xl scroll-mt-20">
        <h2 className={heading}>Followed searches</h2>
        {followed.length === 0 ? (
          <p className="text-sm text-zinc-500">None. Run a search and press Follow this search; new matches then come in your new-finds email.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {followed.map((s) => (
              <li key={s.id} className="flex items-center gap-3">
                <Link href={`/search?${s.query}&sort=newest`} className="hover:underline">
                  {s.label}
                </Link>
                <form action={unfollowSearch}>
                  <input type="hidden" name="id" value={s.id} />
                  <button className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white">Unfollow</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="max-w-2xl">
        <h2 className={heading}>Muted categories</h2>
        {account.muted.length === 0 ? (
          <p className="text-sm text-zinc-500">None. Mute a category from its page to keep it out of Hot Finds and other category pages; search still shows it.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {account.muted
              .filter((k) => all.some((c) => c.key === k))
              .map((k) => (
                <li key={k} className="flex items-center gap-3">
                  <Link href={categoryPath(all, k)} className="hover:underline">
                    {pathLabel(all, k)}
                  </Link>
                  <MuteButton categoryKey={k} label={pathLabel(all, k)} muted signedIn />
                </li>
              ))}
          </ul>
        )}
      </section>
    </main>
  );
}
