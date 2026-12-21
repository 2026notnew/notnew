"use client";

import { unpublishFind } from "@/lib/actions";
import { PendingButton } from "@/components/PendingButton";
import { previousPath } from "@/components/NavHistory";

/** The same-site page staff came from, or home. */
function cameFrom(): string {
  const prev = previousPath();
  if (prev && prev.split(/[?#]/)[0] !== window.location.pathname) return prev;
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin === window.location.origin && ref.pathname !== window.location.pathname) {
      return ref.pathname + ref.search;
    }
  } catch {
    // Unparseable referrer: go home.
  }
  return "/";
}

/**
 * Unpublish from a find's own page. The page 404s once the find is pending,
 * so the action sends staff back to the page they came from (or home).
 */
export function UnpublishButton({ id, className }: { id: string; className?: string }) {
  return (
    <form
      action={(formData) => {
        formData.set("back", cameFrom());
        return unpublishFind(formData);
      }}
    >
      <input type="hidden" name="id" value={id} />
      <PendingButton pendingText="Unpublishing…" className={className}>
        Unpublish
      </PendingButton>
    </form>
  );
}
