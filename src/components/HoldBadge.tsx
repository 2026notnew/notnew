/** A review hold from config/moderation-rules.json, e.g. "R9: Raider Moto (sold stock?)". */
export function HoldBadge({ reason, block = false }: { reason: string; block?: boolean }) {
  const id = reason.split(":")[0];
  return block ? (
    <p className="mt-2 rounded bg-rose-100 px-2 py-1 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200" title="Held for review by a moderation rule">
      <strong className="font-bold uppercase tracking-wide">Rule hold</strong> · {reason}
    </p>
  ) : (
    <span className="shrink-0 rounded bg-rose-100 px-1 text-[10px] font-bold uppercase text-rose-900 dark:bg-rose-950 dark:text-rose-200" title={reason}>
      Hold {id}
    </span>
  );
}
