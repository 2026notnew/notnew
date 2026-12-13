/**
 * The starting category tree draft (config/category-draft.json): which node
 * each Curiosities item would go to, and counts per node. Pure; the review page
 * and scripts/draft-category-tree.ts both use it. Applying is a separate click.
 */
import draftJson from "../../config/category-draft.json" with { type: "json" };
import { hasKeyword, words } from "./posters.ts";
import { themeOf } from "./children.ts";

export type DraftNode = {
  key: string;
  label: string;
  slug?: string;
  parentKey?: string;
  theme?: string;
  existing?: boolean;
  needShop?: boolean;
  keywords?: string[];
  shops?: string[];
};

export const DRAFT = draftJson as { nodes: DraftNode[] };

function hostOf(url: string | null | undefined): string {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : "";
  } catch {
    return "";
  }
}

/** Where the draft would put one item, and why; null = stays in Curiosities. */
export function placeInDraft(
  item: { title: string; url?: string | null; theme?: string | null },
  nodes: DraftNode[] = DRAFT.nodes,
): { key: string; why: string } | null {
  const text = words(item.title);
  const host = hostOf(item.url);
  const theme = themeOf(item);
  // Keywords and themes first, so a lamp from Pamono is Lighting, not just Design;
  // then shops, for titles with no telling word.
  for (const n of nodes) {
    const onShop = !!n.shops?.some((s) => host === s || host.endsWith(`.${s}`));
    if (n.needShop && !onShop) continue;
    const kw = n.keywords?.find((k) => hasKeyword(text, k));
    if (kw) return { key: n.key, why: `"${kw}"` };
    if (n.theme && theme === n.theme) return { key: n.key, why: `theme ${theme}` };
  }
  for (const n of nodes) {
    if (n.needShop) continue;
    const shop = n.shops?.find((s) => host === s || host.endsWith(`.${s}`));
    if (shop) return { key: n.key, why: `shop ${shop}` };
  }
  return null;
}

export type DraftCount = { node: DraftNode; own: number; total: number; examples: string[] };

/** Counts per node (own = placed directly, total = with everything nested). */
export function draftCounts(
  items: { title: string; url?: string | null; theme?: string | null }[],
  nodes: DraftNode[] = DRAFT.nodes,
): { counts: DraftCount[]; unplaced: string[] } {
  const own = new Map<string, string[]>();
  const unplaced: string[] = [];
  for (const it of items) {
    const p = placeInDraft(it, nodes);
    if (p) own.set(p.key, [...(own.get(p.key) ?? []), it.title]);
    else unplaced.push(it.title);
  }
  const kids = (k: string) => nodes.filter((n) => n.parentKey === k);
  const total = (k: string): number => (own.get(k)?.length ?? 0) + kids(k).reduce((s, c) => s + total(c.key), 0);
  return {
    counts: nodes.map((n) => ({
      node: n,
      own: own.get(n.key)?.length ?? 0,
      total: total(n.key),
      examples: (own.get(n.key) ?? []).slice(0, 4),
    })),
    unplaced,
  };
}
