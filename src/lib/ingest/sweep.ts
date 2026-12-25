import type { SourceSite } from "@prisma/client";

/**
 * The listing sweep's loop: which find to ask about next, how long to wait, when
 * to give up on a shop. No database or network here (check.ts passes those in),
 * so scripts/listing-status.test.mjs can run it.
 */

export type CheckOutcome = "live" | "gone" | "relisted" | "unknown" | "skipped";

export type CheckResult = {
  outcome: CheckOutcome;
  blocked?: boolean;
  note?: string;
  /** The shop refused Node's fetch and answered the Chrome-like one. */
  viaBrowser?: boolean;
};

export type SweepResult = {
  /** Finds due a check when the sweep started. */
  due: number;
  checked: number;
  /** Due finds left alone because their source's API keys aren't set (not in `due`). */
  noKeys: Partial<Record<SourceSite, number>>;
  bySource: Partial<Record<SourceSite, Record<CheckOutcome, number>>>;
  /** Sources (or, for OTHER, shop hosts) we stopped asking because they kept blocking us. */
  stopped: string[];
  /** Due finds not asked about because their shop (keyed as in `stopped`) had been stopped. */
  leftUnchecked: Record<string, number>;
  /** Answered only after the Chrome-like retry. */
  viaBrowser: number;
  /** Per shop host: checks that got an answer, and refusals even as Chrome (counted by what the refusal said). */
  byHost: Record<
    string,
    { answered: number; refused: number; refusals: Record<string, number>; unclear: number; gone: number; why?: string }
  >;
  notes: string[];
};

export type DueFind = { id: string; title: string; url: string; sourceSite: SourceSite };

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "?";
  }
};

// Many unrelated shops share OTHER, so a block stops that shop, not the source.
const shopOf = (f: DueFind) => (f.sourceSite === "OTHER" ? hostOf(f.url) : f.sourceSite);

export async function runSweep<T extends DueFind>(
  due: T[],
  opts: {
    /** Most checks to make. Finds at stopped shops don't count: they keep their old check date, so they sort first every run and would use the cap up. */
    max: number;
    /** Sources that can't answer without API keys we don't have. Asking them would use up checks for nothing (2026-12-24: 1,246 of 5,000 were eBay). */
    noKeys?: SourceSite[];
    gapMs: (source: SourceSite) => number;
    /** null: the find went away since the list was read. */
    check: (find: T) => Promise<CheckResult | null>;
    /** Notes worth a line per find in the report, besides gone and relisted. */
    reportNotes: string[];
    sleep?: (ms: number) => Promise<unknown>;
    now?: () => number;
  },
): Promise<SweepResult> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const noKeys: SweepResult["noKeys"] = {};
  let queue = due.filter((f) => {
    if (!opts.noKeys?.includes(f.sourceSite)) return true;
    noKeys[f.sourceSite] = (noKeys[f.sourceSite] ?? 0) + 1;
    return false;
  });
  const result: SweepResult = {
    due: queue.length, checked: 0, noKeys, bySource: {}, stopped: [], leftUnchecked: {}, viaBrowser: 0, byHost: {}, notes: [],
  };
  const blockedInARow: Record<string, number> = {};
  const lastAsked: Record<string, number> = {};

  while (queue.length && result.checked < opts.max) {
    // Interleave shops so the per-shop gap rarely means waiting.
    const t = now();
    const i = Math.max(0, queue.findIndex((f) => t - (lastAsked[hostOf(f.url)] ?? 0) >= opts.gapMs(f.sourceSite)));
    const find = queue.splice(i, 1)[0];
    const src = find.sourceSite;
    const host = hostOf(find.url);
    const who = shopOf(find);
    const wait = (lastAsked[host] ?? 0) + opts.gapMs(src) - now();
    if (wait > 0) await sleep(wait);

    const r = await opts.check(find);
    if (!r) continue;
    // A check can make a second request, so the gap counts from its end.
    lastAsked[host] = now();
    result.checked++;
    if (r.viaBrowser) result.viaBrowser++;
    const h = (result.byHost[host] ??= { answered: 0, refused: 0, refusals: {}, unclear: 0, gone: 0 });
    if (r.outcome === "gone") h.gone++;
    if (r.outcome === "unknown" && r.blocked) {
      h.refused++;
      const said = r.note ?? "?";
      h.refusals[said] = (h.refusals[said] ?? 0) + 1;
    } else if (r.outcome === "unknown") {
      h.unclear++;
      h.why ??= r.note;
    } else if (r.outcome !== "skipped") h.answered++;
    const tally = (result.bySource[src] ??= { live: 0, gone: 0, relisted: 0, unknown: 0, skipped: 0 });
    tally[r.outcome]++;
    if (r.outcome === "gone" || r.outcome === "relisted" || (r.note && opts.reportNotes.includes(r.note))) {
      result.notes.push(`${src} ${find.id} "${find.title.slice(0, 60)}": ${r.note ?? r.outcome} ${find.url}`);
    }

    // Three blocks in a row from one shop (or API source): stop asking it until the next run.
    blockedInARow[who] = r.blocked ? (blockedInARow[who] ?? 0) + 1 : 0;
    if (blockedInARow[who] >= 3) {
      const before = queue.length;
      queue = queue.filter((f) => shopOf(f) !== who);
      result.stopped.push(who);
      result.leftUnchecked[who] = before - queue.length;
    }
  }
  return result;
}
