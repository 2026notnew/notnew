"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const PREV = "nn:prevPath";
const CURRENT = "nn:currentPath";

/**
 * Remembers the previous in-site page across client-side navigations, which
 * document.referrer does not see. Read it with previousPath().
 */
export function NavHistory() {
  const pathname = usePathname();
  useEffect(() => {
    try {
      const here = window.location.pathname + window.location.search;
      const last = sessionStorage.getItem(CURRENT);
      if (last && last !== here) sessionStorage.setItem(PREV, last);
      sessionStorage.setItem(CURRENT, here);
    } catch {
      // Storage blocked: callers fall back to the referrer.
    }
  }, [pathname]);
  return null;
}

/** The in-site page before this one, if known. */
export function previousPath(): string | null {
  try {
    return sessionStorage.getItem(PREV);
  } catch {
    return null;
  }
}
