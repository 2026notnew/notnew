/**
 * Writes a find's description in one of the voices in voices.ts. One short
 * model call per item: when it's imported into the queue (describeQueued), when
 * you approve one that has none, or when you ask for a rewrite. Without ANTHROPIC_API_KEY, or if a call fails, the
 * find gets a plain one-line description you can edit before posting.
 */
import Anthropic, { BadRequestError, RateLimitError } from "@anthropic-ai/sdk";
import type { SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sourceLabel } from "@/lib/categories";
import { snapshotOf } from "@/lib/find-snapshot";
import { fetchSellerText } from "./seller-text";
import {
  VOICES,
  VOICE_BY_ID,
  buildPrompt,
  cleanDescription,
  looksLikeMeta,
  plainDescription,
  isPlainDescription,
  rotateVoice,
  eraLabel,
  wordCount,
  FEATURED_MIN_WORDS,
  type FindFacts,
  type Voice,
} from "./voices";

/** Override with DESCRIPTION_MODEL in .env.local. */
const MODEL = process.env.DESCRIPTION_MODEL || "claude-opus-5-5";

export function descriptionsEnabled(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// The SDK waits out the retry-after header between its own retries.
let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 60_000, maxRetries: 4 });
  return client;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One-off calls (approve, Generate, the small rewrite scripts) go one at a time,
// and after a 429 that outlasted the SDK's retries nobody calls until retry-after
// has passed. Bulk work doesn't come through here: see describeBatch.
let gate: Promise<unknown> = Promise.resolve();
let coolUntil = 0;
function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const run = gate.then(async () => {
    const wait = coolUntil - Date.now();
    if (wait > 0) await sleep(wait);
    return fn();
  });
  gate = run.catch(() => {});
  return run;
}
function noteRateLimit(e: RateLimitError) {
  const secs = Number(e.headers?.get?.("retry-after"));
  coolUntil = Date.now() + (Number.isFinite(secs) && secs > 0 ? secs : 60) * 1000;
}

/** The voice for a new find: the one you picked, or the least used so far. */
export async function chooseVoice(picked: string | null | undefined): Promise<Voice> {
  const named = picked ? VOICE_BY_ID.get(picked) : undefined;
  if (named) return named;
  const counts = await prisma.find.groupBy({
    by: ["voice"],
    where: { voice: { in: VOICES.map((v) => v.id) } },
    _count: { _all: true },
  });
  return rotateVoice(new Map(counts.map((c) => [c.voice ?? "", c._count._all])));
}

/** The facts a voice may use, from a find. */
export function factsOf(find: {
  title: string;
  category: string;
  categoryLabel?: string | null;
  sourceSite: SourceSite;
  url?: string | null;
  sourceName?: string | null;
  eraTag: string | null;
  price: number | null;
  location: string | null;
  priceText?: string | null;
  sellerText?: string | null;
}): FindFacts {
  const usd = find.price !== null ? `$${Math.round(find.price).toLocaleString("en-US")}` : null;
  return {
    title: find.title,
    category: find.categoryLabel ?? find.category,
    source: sourceLabel(find.sourceSite, find.sourceName, find.url),
    era: find.eraTag,
    price: usd && find.priceText ? `${usd} (listed as ${find.priceText})` : usd,
    location: find.location,
    sellerText: find.sellerText ?? null,
    sourceUrl: find.url ?? null,
  };
}

/** The fixed part (rules, voice) is the cached system prompt; the find, its photo and the seller's text are the per-find user turn. */
function requestOf(facts: FindFacts, voice: Voice, imageUrl: string | null, featured?: { earlier: string | null }) {
  const { system, text } = buildPrompt(facts, voice, featured);
  return {
    system: [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const } }],
    text,
    content: imageUrl
      ? [{ type: "image" as const, source: { type: "url" as const, url: imageUrl } }, { type: "text" as const, text }]
      : [{ type: "text" as const, text }],
  };
}

/** A reply turned into description text, or null when it's a refusal, too short or narrates the brief. */
function usable(res: { stop_reason: string | null; content: { type: string; text?: string }[] }, featured: boolean): string | null {
  if (res.stop_reason === "refusal") return null;
  const out = cleanDescription(
    res.content
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n"),
    featured ? 2400 : 900,
  );
  if (out.length < 20) return null;
  if (looksLikeMeta(out)) {
    console.error(`Description talked about the brief instead: ${out.slice(0, 80)}`);
    return null;
  }
  return out;
}

/** One description. `written` is false when it's the plain fallback. */
export async function writeDescription(
  facts: FindFacts,
  voice: Voice,
  imageUrl: string | null,
  featured?: { earlier: string | null },
): Promise<{ text: string; written: boolean }> {
  const fallback = { text: plainDescription(facts), written: false };
  if (!descriptionsEnabled()) return fallback;

  // The seller's own words, read from the listing page when the importer didn't keep them.
  if (!facts.sellerText) facts = { ...facts, sellerText: await fetchSellerText(facts.sourceUrl) };
  const req = requestOf(facts, voice, imageUrl, featured);

  const full = () =>
    anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: req.system,
      messages: [{ role: "user", content: req.content }],
    });

  // If the photo can't be fetched, or the model set in DESCRIPTION_MODEL
  // doesn't take one of the options above, try once with text alone.
  const plain = () =>
    anthropic().messages.create({
      model: MODEL,
      max_tokens: 4000,
      system: req.system,
      messages: [{ role: "user", content: req.text }],
    });

  try {
    // Two tries: a reply that narrates the brief instead of writing it is
    // thrown away rather than published.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await oneAtATime(async () => {
        try {
          return await full();
        } catch (e) {
          if (!(e instanceof BadRequestError)) throw e;
          return plain();
        }
      });
      const out = usable(res, !!featured);
      if (out) return { text: out, written: true };
      if (res.stop_reason === "refusal") return fallback;
    }
    return fallback;
  } catch (e) {
    if (e instanceof RateLimitError) noteRateLimit(e);
    console.error("Description failed:", e instanceof Error ? e.message : e);
    return fallback;
  }
}

export type BatchJob = {
  key: string;
  facts: FindFacts;
  voice: Voice;
  imageUrl: string | null;
  featured?: { earlier: string | null };
};

/**
 * Many descriptions as one Message Batch: a single create call, then a poll
 * every 30s until it ends (up to DESCRIBE_BATCH_WAIT_MIN, default 60, then it's
 * cancelled). No parallel calls, so nothing to rate limit. A request that
 * errors on its photo is sent once more, as text alone, in a second batch.
 * Returns text by job key for the replies that are usable; the rest are
 * absent and the caller leaves them blank for the next run.
 */
export async function describeBatch(jobs: BatchJob[], log?: (line: string) => void): Promise<Map<string, string>> {
  const done = new Map<string, string>();
  if (!jobs.length || !descriptionsEnabled()) return done;
  const run = async (list: BatchJob[], withPhoto: boolean): Promise<BatchJob[]> => {
    const byId = new Map(list.map((j, i) => [`d${i}`, j]));
    const b = await anthropic().messages.batches.create({
      requests: list.map((j, i) => {
        const req = requestOf(j.facts, j.voice, withPhoto ? j.imageUrl : null, j.featured);
        return {
          custom_id: `d${i}`,
          params: { model: MODEL, max_tokens: 4000, system: req.system, messages: [{ role: "user" as const, content: req.content }] },
        };
      }),
    });
    log?.(`  batch ${b.id}: ${list.length} requests${withPhoto ? "" : " (text only)"}`);
    const deadline = Date.now() + (Number(process.env.DESCRIBE_BATCH_WAIT_MIN) || 60) * 60_000;
    let status = b;
    while (status.processing_status !== "ended") {
      if (Date.now() > deadline) {
        await anthropic().messages.batches.cancel(b.id).catch(() => {});
        log?.(`  batch ${b.id} didn't finish in time; cancelled, the rest retry next run`);
        break;
      }
      await sleep(Number(process.env.DESCRIBE_BATCH_POLL_MS) || 30_000);
      status = await anthropic().messages.batches.retrieve(b.id);
    }
    const retry: BatchJob[] = [];
    for await (const r of await anthropic().messages.batches.results(b.id)) {
      const job = byId.get(r.custom_id);
      if (!job) continue;
      if (r.result.type === "succeeded") {
        const out = usable(r.result.message, !!job.featured);
        if (out) done.set(job.key, out);
      } else if (r.result.type === "errored" && r.result.error.error?.type === "invalid_request_error" && job.imageUrl) {
        retry.push(job);
      }
    }
    return retry;
  };
  try {
    const retry = await run(jobs, true);
    if (retry.length) await run(retry, false);
  } catch (e) {
    console.error("Description batch failed:", e instanceof Error ? e.message : e);
  }
  return done;
}

/**
 * Fill in an empty description on a draft from the queue. Leaves it alone
 * if you've typed one in the meantime or already posted it.
 */
export async function describeFind(findId: string): Promise<void> {
  const find = await prisma.find.findUnique({
    where: { id: findId },
    include: {
      queueItem: { select: { priceText: true, imageUrl: true, sellerText: true } },
      categoryRef: { select: { label: true } },
    },
  });
  if (!find || find.status !== "DRAFT" || find.description !== "") return;

  const voice = await chooseVoice(find.voice);
  const facts = factsOf({
    ...find,
    categoryLabel: find.categoryRef.label,
    priceText: find.queueItem?.priceText ?? null,
    sellerText: find.sellerText ?? find.queueItem?.sellerText ?? null,
  });
  const photo = find.images[0] ?? find.queueItem?.imageUrl ?? null;
  // Ticked Feature at Approve: write the long version from the start.
  const { text } = await writeDescription(facts, voice, photo, find.featured ? { earlier: null } : undefined);

  await prisma.find.updateMany({
    where: { id: findId, status: "DRAFT", description: "" },
    data: { description: text, voice: voice.id },
  });
}

/**
 * The long write-up for a featured find, in its own voice. Skips finds whose
 * description is already long (written before, or by hand), keeps the old
 * text in revision history, and leaves the find alone if the call fails.
 */
export async function describeFeatured(findId: string, opts: { force?: boolean } = {}): Promise<"written" | "skipped" | "failed"> {
  const find = await prisma.find.findUnique({
    where: { id: findId },
    include: {
      queueItem: { select: { priceText: true, imageUrl: true, sellerText: true } },
      categoryRef: { select: { label: true } },
    },
  });
  if (!find || !find.featured) return "skipped";
  if (!opts.force && wordCount(find.description) >= FEATURED_MIN_WORDS) return "skipped";

  const voice = await chooseVoice(find.voice);
  const facts = factsOf({ ...find, categoryLabel: find.categoryRef.label, priceText: find.queueItem?.priceText ?? null, sellerText: find.sellerText ?? find.queueItem?.sellerText ?? null });
  const photo = find.images[0] ?? find.sourceImages[0] ?? find.queueItem?.imageUrl ?? null;
  const { text, written } = await writeDescription(facts, voice, photo, { earlier: find.description || null });
  if (!written || wordCount(text) < 100) return "failed";

  const before = find.description;
  await prisma.$transaction([
    prisma.findRevision.create({ data: { findId, snapshot: snapshotOf(find), editorName: "featured write-up" } }),
    prisma.find.updateMany({ where: { id: findId, description: before }, data: { description: text, voice: voice.id } }),
  ]);
  return "written";
}

/**
 * A fresh description for a posted find (long if featured), in its voice,
 * ignoring the old text when it narrates the brief. Old text kept as a revision.
 */
export async function redescribe(findId: string): Promise<"written" | "failed"> {
  const find = await prisma.find.findUnique({
    where: { id: findId },
    include: {
      queueItem: { select: { priceText: true, imageUrl: true, sellerText: true } },
      categoryRef: { select: { label: true } },
    },
  });
  if (!find) return "failed";
  const voice = await chooseVoice(find.voice);
  const facts = factsOf({ ...find, categoryLabel: find.categoryRef.label, priceText: find.queueItem?.priceText ?? null, sellerText: find.sellerText ?? find.queueItem?.sellerText ?? null });
  const photo = find.images[0] ?? find.sourceImages[0] ?? find.queueItem?.imageUrl ?? null;
  // The "Spotted on ..." fallback says nothing a writer could build on.
  const earlier = find.description && !looksLikeMeta(find.description) && !isPlainDescription(find.description) ? find.description : null;
  const { text, written } = await writeDescription(facts, voice, photo, find.featured ? { earlier } : undefined);
  if (!written || (find.featured && wordCount(text) < 100)) return "failed";
  await prisma.$transaction([
    prisma.findRevision.create({ data: { findId, snapshot: snapshotOf(find), editorName: "description rewrite" } }),
    prisma.find.updateMany({ where: { id: findId, description: find.description }, data: { description: text, voice: voice.id } }),
  ]);
  return "written";
}

/**
 * `redescribe` for many posted finds at once, as one batch (the "Spotted on"
 * backlog). Same result per find: old text kept as a revision, blank-safe write.
 */
export async function redescribeMany(findIds: string[], log?: (line: string) => void): Promise<{ written: number; failed: number }> {
  const tally = { written: 0, failed: 0 };
  if (!findIds.length || !descriptionsEnabled()) return tally;
  const finds = await prisma.find.findMany({
    where: { id: { in: findIds } },
    include: { queueItem: { select: { priceText: true, imageUrl: true, sellerText: true } }, categoryRef: { select: { label: true } } },
  });
  const usage = new Map<string, number>();
  for (const c of await prisma.find.groupBy({ by: ["voice"], where: { voice: { in: VOICES.map((v) => v.id) } }, _count: { _all: true } })) usage.set(c.voice ?? "", c._count._all);
  const jobs: BatchJob[] = [];
  for (const find of finds) {
    const named = find.voice ? VOICE_BY_ID.get(find.voice) : undefined;
    const voice = named ?? rotateVoice(usage);
    usage.set(voice.id, (usage.get(voice.id) ?? 0) + 1);
    const facts = factsOf({ ...find, categoryLabel: find.categoryRef.label, priceText: find.queueItem?.priceText ?? null, sellerText: find.sellerText ?? find.queueItem?.sellerText ?? null });
    facts.sellerText ??= await fetchSellerText(find.url);
    const earlier = find.description && !looksLikeMeta(find.description) && !isPlainDescription(find.description) ? find.description : null;
    jobs.push({ key: find.id, facts, voice, imageUrl: find.images[0] ?? find.sourceImages[0] ?? find.queueItem?.imageUrl ?? null, featured: find.featured ? { earlier } : undefined });
  }
  const texts = await describeBatch(jobs, log);
  for (const find of finds) {
    const text = texts.get(find.id);
    if (!text || (find.featured && wordCount(text) < 100)) {
      tally.failed++;
      continue;
    }
    const voice = jobs.find((j) => j.key === find.id)!.voice;
    await prisma.$transaction([
      prisma.findRevision.create({ data: { findId: find.id, snapshot: snapshotOf(find), editorName: "description rewrite" } }),
      prisma.find.updateMany({ where: { id: find.id, description: find.description }, data: { description: text, voice: voice.id } }),
    ]);
    tally.written++;
  }
  return tally;
}

/**
 * Descriptions for queued items, written when they're imported so the queue
 * and the bulk approver show real text. Approve keeps an item's description
 * (approveQueueItem in queue-actions.ts). Covers every QUEUED item with none
 * yet, so an item whose call failed last run is tried again on the next one;
 * a failed call leaves it empty, and Approve falls back as before.
 */
export async function describeQueued(opts: { limit?: number; log?: (line: string) => void } = {}): Promise<{ written: number; failed: number }> {
  const tally = { written: 0, failed: 0 };
  if (!descriptionsEnabled()) return tally;
  const items = await prisma.queueItem.findMany({
    where: { status: "QUEUED", description: null },
    orderBy: { queuedAt: "desc" },
    take: opts.limit ?? 500,
    include: { categoryRef: { select: { label: true } } },
  });
  if (!items.length) return tally;
  // Spread the voices: count what posted finds and earlier queue texts use, then
  // hand each item the least used one so a big import doesn't all get the same author.
  const [finds, queued] = await Promise.all([
    prisma.find.groupBy({ by: ["voice"], where: { voice: { in: VOICES.map((v) => v.id) } }, _count: { _all: true } }),
    prisma.queueItem.groupBy({ by: ["voice"], where: { status: "QUEUED", description: { not: null }, voice: { in: VOICES.map((v) => v.id) } }, _count: { _all: true } }),
  ]);
  const usage = new Map<string, number>();
  for (const c of [...finds, ...queued]) usage.set(c.voice ?? "", (usage.get(c.voice ?? "") ?? 0) + c._count._all);

  // Listing pages for the seller's text, five at a time (shops, not the API); kept on the item.
  const sellerTexts = new Map<string, string | null>();
  let next = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let i = next++; i < items.length; i = next++) {
        const q = items[i];
        const t = q.sellerText ?? (await fetchSellerText(q.url));
        sellerTexts.set(q.id, t);
        if (t && !q.sellerText) await prisma.queueItem.updateMany({ where: { id: q.id, sellerText: null }, data: { sellerText: t } });
      }
    }),
  );
  const jobs: (BatchJob & { id: string })[] = [];
  for (const q of items) {
    const voice = rotateVoice(usage);
    usage.set(voice.id, (usage.get(voice.id) ?? 0) + 1);
    jobs.push({ id: q.id, key: q.id, voice, imageUrl: q.imageUrl || null, facts: queueFactsOf({ ...q, sellerText: sellerTexts.get(q.id) ?? null }) });
  }
  const texts = await describeBatch(jobs, opts.log);
  for (const j of jobs) {
    const text = texts.get(j.key);
    if (!text) {
      tally.failed++;
      opts.log?.(`  description failed, will retry next run: ${items.find((q) => q.id === j.id)!.title.slice(0, 60)}`);
      continue;
    }
    // Only fill a blank: an item approved or written meanwhile is left alone.
    const r = await prisma.queueItem.updateMany({ where: { id: j.id, status: "QUEUED", description: null }, data: { description: text, voice: j.voice.id } });
    if (r.count) tally.written++;
  }
  return tally;
}

type QueueFacts = {
  title: string; category: string; categoryRef: { label: string } | null; source: SourceSite; url: string; sourceName: string | null;
  eraYear: number | null; priceUsd: number | null; location: string | null; priceText: string | null; sellerText: string | null; imageUrl: string;
};

function queueFactsOf(q: QueueFacts): FindFacts {
  return factsOf({
    title: q.title,
    category: q.category,
    categoryLabel: q.categoryRef?.label,
    sourceSite: q.source,
    url: q.url,
    sourceName: q.sourceName,
    eraTag: eraLabel(q.eraYear),
    price: q.priceUsd,
    location: q.location,
    priceText: q.priceText,
    sellerText: q.sellerText,
  });
}

/** One queued item's description in `voice`; writes nothing. */
export function writeQueueDescription(q: QueueFacts, voice: Voice) {
  return writeDescription(queueFactsOf(q), voice, q.imageUrl || null);
}

/**
 * A fresh description for the edit page's Generate / Regenerate button. It
 * writes nothing: the text goes into the form, and saving the form keeps it.
 */
export async function draftDescription(findId: string): Promise<{ text: string; voice: string } | null> {
  const find = await prisma.find.findUnique({
    where: { id: findId },
    include: {
      queueItem: { select: { priceText: true, imageUrl: true, sellerText: true } },
      categoryRef: { select: { label: true } },
    },
  });
  if (!find || !descriptionsEnabled()) return null;
  const voice = await chooseVoice(find.voice);
  const facts = factsOf({ ...find, categoryLabel: find.categoryRef.label, priceText: find.queueItem?.priceText ?? null, sellerText: find.sellerText ?? find.queueItem?.sellerText ?? null });
  const photo = find.images[0] ?? find.sourceImages[0] ?? find.queueItem?.imageUrl ?? null;
  const earlier = find.description && !looksLikeMeta(find.description) && !isPlainDescription(find.description) ? find.description : null;
  const { text, written } = await writeDescription(facts, voice, photo, find.featured ? { earlier } : undefined);
  return written ? { text, voice: voice.id } : null;
}
