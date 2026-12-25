import type { Metadata } from "next";
import { enterSite } from "./actions";
import { safeNext } from "@/lib/site-gate";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: SITE_NAME, robots: { index: false, follow: false } };

export default async function EnterPage({ searchParams }: { searchParams: Promise<{ next?: string; wrong?: string }> }) {
  const { next, wrong } = await searchParams;
  return (
    <main className="mx-auto max-w-sm px-4 py-20">
      <h1 className="text-3xl font-black tracking-tight">{SITE_NAME}</h1>
      <p className="mt-3 text-zinc-600 dark:text-zinc-400">This site is open to invited visitors. Enter the password you were given.</p>
      <form action={enterSite} className="mt-8 flex flex-col gap-3">
        <input type="hidden" name="next" value={safeNext(next)} />
        <input
          type="password"
          name="password"
          autoFocus
          autoComplete="current-password"
          placeholder="Password"
          aria-label="Password"
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
        />
        {wrong && <p className="text-sm text-red-600">That isn&apos;t it. Try again.</p>}
        <button type="submit" className="rounded-md bg-zinc-900 px-3 py-2 font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
          Come in
        </button>
      </form>
    </main>
  );
}
