import { holdLabel, holdWords } from "@/lib/hold-words";

/** A review hold from config/moderation-rules.json, e.g. "R9: Raider Moto (sold stock?)". */
export function HoldBadge({ reason, block = false }: { reason: string; block?: boolean }) {
  return block ? (
    <p className="mt-2 rounded bg-rose-100 px-2 py-1 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200" title="Held for review by a moderation rule">
      <strong className="font-bold uppercase tracking-wide">{holdLabel(reason)}</strong> · {holdWords(reason).words}
    </p>
  ) : (
    <span className="shrink-0 rounded bg-rose-100 px-1 text-[10px] font-bold uppercase text-rose-900 dark:bg-rose-950 dark:text-rose-200" title={reason}>
      {holdLabel(reason)}
    </span>
  );
}

/** A queue item with no written description yet: it can't be approved in bulk until one is written. */
export function NoDescriptionBadge() {
  return (
    <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-bold uppercase text-amber-900 dark:bg-amber-950 dark:text-amber-200" title="The description hasn't been written yet. Bulk approve leaves it in the queue.">
      Needs description
    </span>
  );
}
