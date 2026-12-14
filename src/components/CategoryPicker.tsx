import { moveItems } from "@/lib/category-actions";
import type { CategoryOption } from "@/lib/categories";
import { CategoryOptions } from "@/components/CategoryOptions";

/** Staff-only: move one find ("f:id") or queue item ("q:id") to another category. Logged. */
export function CategoryPicker({
  item,
  current,
  options,
  favorites = [],
  className = "",
}: {
  item: string;
  current: string;
  options: CategoryOption[];
  favorites?: readonly string[];
  className?: string;
}) {
  return (
    <form action={moveItems} className={`flex items-center gap-1 ${className}`}>
      <input type="hidden" name="item" value={item} />
      <select
        name="to"
        defaultValue={current}
        aria-label="Category"
        className="max-w-[12rem] rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
      >
        <CategoryOptions options={options} favorites={favorites} />
      </select>
      <button className="rounded border border-zinc-300 px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
        Move
      </button>
    </form>
  );
}
