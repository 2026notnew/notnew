"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CategoryOption } from "@/lib/categories";

/**
 * A category picker that stands in for a <select>: a native menu of ~180
 * categories runs off the bottom of the screen and won't scroll in every
 * browser (Safari, iPad), so this opens its own list, scrollable inside its
 * box and with a search field. Favorites sit above it as a strip of chips,
 * so they don't push the tree down. Submits like a select: a field named `name`.
 * Server pages can't pass functions to it, hence labels and suffixes as data.
 */
export function CategorySelect({
  name,
  options,
  favorites = [],
  exclude,
  defaultValue = "",
  value,
  onChange,
  labelFor = (o) => o.label,
  labels = {},
  suffixes = {},
  empty,
  placeholder = "Choose…",
  required = false,
  ariaLabel = "Category",
  className = "",
}: {
  name: string;
  options: CategoryOption[];
  favorites?: readonly string[];
  exclude?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (key: string) => void;
  labelFor?: (o: CategoryOption) => string;
  /** Whole labels for some keys ("Keep in Jewelry"), shown as written. */
  labels?: Record<string, string>;
  /** Text after some keys' labels, such as a count: " (12)". */
  suffixes?: Record<string, string>;
  /** Button text while nothing is picked and there's no `empty` entry. */
  placeholder?: string;
  /** An entry for "" at the top ("Any category", "Top level"); also the button text while nothing is picked. */
  empty?: string;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  const full = (o: CategoryOption) => (labels[o.key] ?? labelFor(o)) + (suffixes[o.key] ?? "");
  const shownOptions = useMemo(() => (exclude ? options.filter((o) => o.key !== exclude) : options), [options, exclude]);
  const favs = useMemo(() => {
    const byKey = new Map(shownOptions.map((o) => [o.key, o]));
    return favorites.map((k) => byKey.get(k)).filter((o): o is CategoryOption => !!o);
  }, [shownOptions, favorites]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: { key: string; text: string; depth: number }[] = [];
    if (empty !== undefined && !q) out.push({ key: "", text: empty, depth: 0 });
    for (const o of shownOptions) {
      const text = full(o);
      if (q) {
        if (text.toLowerCase().includes(q)) out.push({ key: o.key, text, depth: 0 });
        continue;
      }
      // Unfiltered: the tree, indented, each row by its own name.
      const parts = o.label.split(" › ");
      const own = labels[o.key] ? text : text.replace(o.label, parts[parts.length - 1]);
      out.push({ key: o.key, text: own, depth: parts.length - 1 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownOptions, query, empty, labelFor, labels, suffixes]);

  const chosen = options.find((o) => o.key === current);
  const shown = chosen ? full(chosen) : current ? current : (empty ?? placeholder);

  const pick = (key: string) => {
    if (value === undefined) setOwn(key);
    onChange?.(key);
    setOpen(false);
    setQuery("");
    button.current?.focus();
  };

  // Below the button when there's room, else above; never taller than the space there.
  const measure = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(Math.max(r.width, 288), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    if (below >= 260 || below >= above) setPlace({ left, width, top: r.bottom + 4, maxHeight: Math.min(below - 4, 480) });
    else setPlace({ left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(above - 4, 480) });
  };

  const openPanel = () => {
    measure();
    const at = rows.findIndex((r) => r.key === current);
    setActive(at >= 0 ? at : 0);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    const move = () => measure();
    document.addEventListener("pointerdown", away);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", move);
      window.removeEventListener("scroll", move, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // On opening, the current category sits mid-list, with its neighbours in view.
  useEffect(() => {
    if (open && current) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, rows.length - 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
    else if (e.key === "Enter") {
      if (rows[active]) pick(rows[active].key);
    }
    else if (e.key === "Escape") setOpen(false);
    else return;
    e.preventDefault();
  };

  return (
    <span className="relative inline-flex min-w-0">
      <input type="hidden" name={name} value={current} />
      {required && (
        // A hidden field can't be required; this one can, and the browser's prompt points at the picker.
        <input
          tabIndex={-1}
          aria-hidden
          required
          value={current}
          onChange={() => {}}
          onFocus={() => button.current?.focus()}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
      )}
      <button
        ref={button}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPanel())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            openPanel();
          }
        }}
        className={`flex min-w-0 items-center justify-between gap-1 text-left ${className}`}
      >
        <span className={`truncate ${chosen || current ? "" : "text-zinc-500"}`}>{shown}</span>
        <span aria-hidden className="shrink-0 text-zinc-400">▾</span>
      </button>
      {open && place && (
        <div
          ref={panel}
          style={{ position: "fixed", left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
          className="z-50 flex flex-col overflow-hidden rounded-md border border-zinc-300 bg-white text-sm shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            placeholder="Search categories"
            aria-controls={listId}
            className="m-2 rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
          {favs.length > 0 && !query && (
            <div className="mx-2 mb-1 flex max-h-16 shrink-0 flex-wrap gap-1 overflow-y-auto" aria-label="Favorites">
              <span aria-hidden className="self-center text-amber-500">★</span>
              {favs.map((o) => {
                const parts = o.label.split(" › ");
                return (
                  <button
                    key={o.key}
                    type="button"
                    title={full(o)}
                    onClick={() => pick(o.key)}
                    className={`max-w-[10rem] truncate rounded-full border px-2 py-0.5 text-xs ${
                      o.key === current
                        ? "border-zinc-800 bg-zinc-800 text-white dark:border-zinc-200 dark:bg-zinc-200 dark:text-zinc-900"
                        : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    }`}
                  >
                    {parts[parts.length - 1]}
                  </button>
                );
              })}
            </div>
          )}
          <ul ref={list} id={listId} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-zinc-200 pb-1 dark:border-zinc-800">
            {rows.length === 0 && <li className="px-3 py-2 text-zinc-500">No category matches</li>}
            {rows.map((r, i) => (
              <li key={r.key || "-"}>
                <button
                  type="button"
                  role="option"
                  aria-selected={r.key === current}
                  data-i={i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(r.key)}
                  style={{ paddingLeft: `${0.75 + r.depth}rem` }}
                  className={`block w-full truncate py-1.5 pr-3 text-left ${i === active ? "bg-zinc-100 dark:bg-zinc-800" : ""} ${
                    r.key === current ? "font-semibold" : ""
                  } ${r.depth === 0 && r.key ? "font-medium text-zinc-900 dark:text-zinc-100" : "text-zinc-700 dark:text-zinc-300"}`}
                >
                  {r.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}
