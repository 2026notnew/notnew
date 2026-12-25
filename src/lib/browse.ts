import { cookies } from "next/headers";

/** Tiles or a compact list, for every page that lists finds; a cookie so it sticks between visits. */
export const VIEW_COOKIE = "nn_view";
export type FindView = "tiles" | "list";

export async function findView(): Promise<FindView> {
  return (await cookies()).get(VIEW_COOKIE)?.value === "list" ? "list" : "tiles";
}

export const CATEGORY_SORTS = {
  best: "Best",
  newest: "Newest",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
} as const;
export type CategorySort = keyof typeof CATEGORY_SORTS;

export function parseCategorySort(v: string | null | undefined): CategorySort {
  return v && v in CATEGORY_SORTS ? (v as CategorySort) : "best";
}

export const CATEGORY_PAGE_SIZE = 48;

export function pageNumber(v: string | null | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 1 ? Math.min(n, 1000) : 1;
}
