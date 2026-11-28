"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * While descriptions are being written, re-reads the page every few seconds
 * so they appear on their own. Stops after two minutes. Text you're typing
 * in a box stays put.
 */
export function QueueRefresher({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      router.refresh();
      if (ticks >= 24) clearInterval(timer);
    }, 5000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}
