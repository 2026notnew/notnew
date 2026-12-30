/**
 * What a chip row is called on a category page. Rows are stored under fixed
 * keys (Model, Subject, Maker); config/filter-labels.json gives the words a
 * visitor sees per category, inherited down the tree. Pure.
 */
import labelsJson from "../../config/filter-labels.json" with { type: "json" };

type Labels = Record<string, Record<string, string>>;
const LABELS = labelsJson.labels as Labels;

/** The row's display name: the category's own override, else the nearest ancestor's, else the key. `ancestorKeys` is the category's ancestors, top first. */
export function filterLabel(categoryKey: string, ancestorKeys: string[], group: string, labels: Labels = LABELS): string {
  for (const k of [categoryKey, ...[...ancestorKeys].reverse()]) {
    const hit = labels[k]?.[group];
    if (hit) return hit;
  }
  return group;
}
