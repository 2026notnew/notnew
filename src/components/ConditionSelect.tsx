import { CONDITIONS, CONDITION_LABELS, type ConditionKey } from "@/lib/condition";

/** The fixed condition list as a <select name="condition">; Unknown reads "Not sure" to the person posting. */
export function ConditionSelect({
  defaultValue = "UNKNOWN",
  className,
  unknownLabel = CONDITION_LABELS.UNKNOWN,
  ariaLabel,
}: {
  defaultValue?: ConditionKey;
  className?: string;
  unknownLabel?: string;
  ariaLabel?: string;
}) {
  return (
    <select name="condition" defaultValue={defaultValue} className={className} aria-label={ariaLabel}>
      {CONDITIONS.map((c) => (
        <option key={c} value={c}>
          {c === "UNKNOWN" ? unknownLabel : CONDITION_LABELS[c]}
        </option>
      ))}
    </select>
  );
}
