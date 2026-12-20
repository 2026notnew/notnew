import { CONDITION_BADGES, CONDITION_LABELS, type ConditionKey } from "@/lib/condition";

const TONE: Partial<Record<ConditionKey, string>> = {
  NOS: "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400",
  NEW_OPEN_BOX: "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400",
  FOR_PARTS: "border-red-600 text-red-700 dark:border-red-500 dark:text-red-400",
};

/** A small pill with the item's condition; nothing when it's unknown. */
export function ConditionBadge({ condition }: { condition: ConditionKey }) {
  if (condition === "UNKNOWN") return null;
  return (
    <span
      title={CONDITION_LABELS[condition]}
      className={`whitespace-nowrap rounded border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${TONE[condition] ?? "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"}`}
    >
      {CONDITION_BADGES[condition]}
    </span>
  );
}
