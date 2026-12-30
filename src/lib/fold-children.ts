/**
 * Folding a maker's model categories into model chips (Wristwatches > Rolex >
 * Submariner becomes Rolex with a Submariner chip). Pure planning; the script
 * scripts/fold-children.ts does the database work.
 */

export type FoldParent = { key: string; label: string };
export type FoldChild = { key: string; slug: string; label: string; theme: string | null };
export type FoldModel = { slug: string; label: string; keywords: string[] };
export type FoldStep = {
  child: FoldChild;
  /** The chip it becomes. */
  model: FoldModel;
  /** True when the parent already had a chip with this slug (its label and keywords are kept, extra keywords added). */
  existing: boolean;
};

/** "Rolex GMT-Master" under Rolex is the model "GMT-Master": the parent's name is dropped from the front. */
export function modelLabel(parentLabel: string, childLabel: string): string {
  const p = parentLabel.trim().toLowerCase();
  const c = childLabel.trim();
  return c.toLowerCase().startsWith(p + " ") ? c.slice(p.length + 1).trim() : c;
}

export function slugify(label: string): string {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * One step per child. A child whose model slug the parent already has joins
 * that chip; otherwise it makes one. Keywords are the chip's own, the child's
 * theme words, its child-only words (config/child-keywords.json, keyed by Theme name or, for a child with no theme, its category key: loose words such as
 * "postwar" that mean something once you are inside the parent) and its label, so a title that was routed to the child still finds the chip.
 */
export function planFold(
  parent: FoldParent,
  children: FoldChild[],
  models: FoldModel[],
  themeWords: Map<string, string[]>,
  into: Map<string, string> = new Map(),
  childWords: Map<string, string[]> = new Map(),
): FoldStep[] {
  const bySlug = new Map(models.map((m) => [m.slug, m]));
  const steps: FoldStep[] = [];
  for (const child of children) {
    const label = modelLabel(parent.label, child.label);
    // `into` joins a child to a chip it doesn't share a name with (Rolex Oyster -> oyster-perpetual).
    const slug = into.get(child.key) ?? slugify(label);
    if (!slug) throw new Error(`${child.key}: no usable model slug from "${child.label}"`);
    const have = bySlug.get(slug);
    const words = [...(have?.keywords ?? []), ...((child.theme && themeWords.get(child.theme)) || []), ...((child.theme && childWords.get(child.theme)) || childWords.get(child.key) || []), label]
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (into.has(child.key) && !have) throw new Error(`${child.key}: --map names the chip "${slug}", which doesn't exist`);
    const model: FoldModel = { slug, label: have?.label ?? label, keywords: [...new Set(words)] };
    bySlug.set(slug, model);
    steps.push({ child, model, existing: !!have });
  }
  return steps;
}
