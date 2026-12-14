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

const LOCK_ID = 7_310_315; // arbitrary, this job's own

export type SuggestRun =
  | { busy: true }
  | {
      busy: false;
      themes: { theme: string; count: number; breakdown: string[]; movable: number; examples: string[] }[];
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
        tx.category.findMany({ select: { key: true, slug: true, theme: true } }),
        tx.categorySuggestion.findMany({ select: { theme: true, status: true, count: true } }),
      ]);
      let rules = await loadThemes(tx, { fresh: true });
      const words = discoverWordThemes([...finds, ...queue], rules);
      const discovered = opts.dry ? words.map((w) => w.theme) : await addThemes(tx, words, "words");
      if (discovered.length && !opts.dry) rules = await loadThemes(tx, { fresh: true });
      const found = themeCounts([...finds, ...queue], existing, SUGGEST, opts.dry ? [...rules, ...words] : rules);
      const themes = found.map((t) => ({
        theme: t.theme,
        count: t.count,
        breakdown: Object.entries(t.breakdown).map(([k, n]) => `${k}:${n}`),
        movable: t.movable,
        examples: t.examples,
      }));
      const { newlyShown, dropped } = suggestionDiff(prev, themes.map((t) => t.theme), SUGGEST.threshold);
      if (!opts.dry) {
        const now = new Date();
        for (const t of themes) {
          // A dismissed or created suggestion keeps its status; only the numbers refresh.
          await tx.categorySuggestion.upsert({
            where: { theme: t.theme },
            create: { theme: t.theme, count: t.count, breakdown: t.breakdown, examples: t.examples, computedAt: now },
            update: { count: t.count, breakdown: t.breakdown, examples: t.examples, computedAt: now },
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
