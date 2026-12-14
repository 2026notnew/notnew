/**
 * The category suggestion job: count items per importer theme across
 * categories and record themes at or over the threshold on /admin/categories.
 * Creates no categories. Used by the nightly scripts/suggest-categories.ts and
 * the "Check for new categories" button. One run at a time: a Postgres
 * advisory lock held for the run's transaction; a second caller gets "busy".
 */
import type { PrismaClient } from "@prisma/client";
import { SUGGEST, discoverWordThemes, themeCounts } from "./children";
import { addThemes, loadThemes } from "./themes-db";
import { suggestionDiff } from "./suggest-diff";
import { childSuggestions } from "./makers";
import { taxonomyFor } from "./taxonomy";

const LOCK_ID = 7_310_315; // arbitrary, this job's own

export type SuggestRun =
  | { busy: true }
  | {
      busy: false;
      themes: { theme: string; count: number; breakdown: string[]; movable: number; examples: string[]; label: string | null; parentKey: string | null }[];
      newlyShown: string[];
      dropped: string[];
      discovered: string[]; // new one-word themes from the word count
    };

export async function runCategorySuggestions(db: PrismaClient, opts: { dry?: boolean } = {}): Promise<SuggestRun> {
  return db.$transaction(
    async (tx) => {
      const [{ ok }] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK_ID}) AS ok`;
      if (!ok) return { busy: true } as const;
      const [finds, queue, existing, prev] = await Promise.all([
        tx.find.findMany({ where: { status: { not: "REJECTED" } }, select: { category: true, title: true, theme: true } }),
        tx.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] } }, select: { category: true, title: true, theme: true } }),
        tx.category.findMany({ select: { key: true, slug: true, theme: true, label: true, parentKey: true } }),
        tx.categorySuggestion.findMany({ select: { theme: true, status: true, count: true } }),
      ]);
      let rules = await loadThemes(tx, { fresh: true });
      const words = discoverWordThemes([...finds, ...queue], rules);
      const discovered = opts.dry ? words.map((w) => w.theme) : await addThemes(tx, words, "words");
      if (discovered.length && !opts.dry) rules = await loadThemes(tx, { fresh: true });
      const found = themeCounts([...finds, ...queue], existing, SUGGEST, opts.dry ? [...rules, ...words] : rules);
      // Word-counted themes only count when they name a real kind of thing ("ring", not "victorian").
      const sources = new Map((await tx.theme.findMany({ select: { theme: true, source: true } })).map((t) => [t.theme, t.source]));
      const byLabel = new Map(existing.map((c) => [c.label.toLowerCase(), c]));
      const top = found.flatMap((t) => {
        const tax = taxonomyFor(t.theme);
        if (!tax && (sources.get(t.theme) ?? "words") === "words") return [];
        // Rings go under Jewelry: an existing top-level Jewelry, or a new one made on accept.
        const parent = tax ? byLabel.get(tax.parent.toLowerCase()) : undefined;
        // Pages stop at three levels: the parent can be top-level or second-level, no deeper.
        if (parent?.parentKey && existing.find((c) => c.key === parent.parentKey)?.parentKey) return [];
        return [{
          theme: t.theme,
          count: t.count,
          breakdown: Object.entries(t.breakdown).map(([k, n]) => `${k}:${n}`),
          movable: t.movable,
          examples: t.examples,
          label: tax?.label ?? null,
          parentKey: tax ? (parent?.key ?? `new:${tax.parent}`) : null,
        }];
      });
      const kw = new Map(rules.map((r) => [r.theme, r.keywords]));
      const kids = childSuggestions([...finds, ...queue], existing, kw).map((c) => ({
        theme: `${c.parentKey}/${c.name}`,
        count: c.count,
        breakdown: [`${c.parentKey}:${c.count}`],
        movable: c.count,
        examples: c.examples,
        label: c.label,
        parentKey: c.parentKey,
      }));
      const themes = [...top, ...kids];
      const { newlyShown, dropped } = suggestionDiff(prev, themes.map((t) => t.theme), 1);
      if (!opts.dry) {
        const now = new Date();
        for (const t of themes) {
          // A dismissed or created suggestion keeps its status; only the numbers refresh.
          await tx.categorySuggestion.upsert({
            where: { theme: t.theme },
            create: { theme: t.theme, count: t.count, breakdown: t.breakdown, examples: t.examples, computedAt: now, label: t.label, parentKey: t.parentKey },
            update: { count: t.count, breakdown: t.breakdown, examples: t.examples, computedAt: now, label: t.label, parentKey: t.parentKey },
          });
        }
        // An open suggestion that fell back under the threshold stops showing.
        await tx.categorySuggestion.updateMany({
          where: { status: "OPEN", theme: { notIn: themes.map((t) => t.theme) } },
          data: { count: 0, computedAt: now },
        });
      }
      return { busy: false, themes, newlyShown, dropped, discovered } as const;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
