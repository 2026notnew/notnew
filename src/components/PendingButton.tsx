"use client";

import { useFormStatus } from "react-dom";

/** A submit button that disables itself and says so while its form is running. */
export function PendingButton({
  children,
  pendingText,
  className,
}: {
  children: React.ReactNode;
  pendingText: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className={`${className ?? ""} disabled:opacity-50`}>
      {pending ? pendingText : children}
    </button>
  );
}
