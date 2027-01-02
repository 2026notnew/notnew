"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Same window as LISTING_VIEW_CHECK_MINUTES: a find checked more recently than this isn't asked about again. */
const FRESH_MS = 15 * 60_000;

/**
 * Renders nothing. After the page is on screen it asks the server to check the
 * original listing (in the background, nobody waits) and, if the source says it
 * is sold or gone, refreshes the page so the Too Late banner appears.
 */
export function LiveStatus({ findId, checkedAt }: { findId: string; checkedAt: string | null }) {
  const router = useRouter();
  useEffect(() => {
    if (checkedAt && Date.now() - new Date(checkedAt).getTime() < FRESH_MS) return;
    const ctl = new AbortController();
    fetch(`/api/finds/${findId}/check`, { method: "POST", signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { availability?: string } | null) => {
        if (j && j.availability && j.availability !== "AVAILABLE") router.refresh();
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [findId, checkedAt, router]);
  return null;
}
