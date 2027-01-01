/**
 * Writes a find's description in one of the voices in voices.ts. One short
 * model call per item: when it's imported into the queue (describeQueued), when
 * you approve one that has none, or when you ask for a rewrite. Without ANTHROPIC_API_KEY, or if a call fails, the
 * find gets a plain one-line description you can edit before posting.
 */
import Anthropic, { APIError, BadRequestError } from "@anthropic-ai/sdk";
import type { SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sourceLabel } from "@/lib/categories";
import { snapshotOf } from "@/lib/find-snapshot";
import { sellerTextFromPage } from "@/lib/ingest/page-images";
import {
  VOICES,
  VOICE_BY_ID,
  buildPrompt,
  cleanDescription,
  looksLikeMeta,
  looksLikeStory,
  sentences,
  invalidQuotes,
  isPhotoLettering,
  quotesIn,
  unsupportedNumbers,
  copiesSeller,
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
const MODEL = process.env.DESCRIPTION_MODEL || "claude-haiku-5-5";

export function descriptionsEnabled(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// The SDK's own retries fire again within a second or two and multiply every 429;
// retries are handled in withBackoff below, which waits what the API asks.
let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 60_000, maxRetries: 0 });
  return client;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MAX_TRIES = 5;

/** Seconds to wait before retrying a 429/5xx: the retry-after header, else 15s doubling to 4 minutes. */
function waitFor(e: APIError, attempt: number): number {
  const ra = Number(e.headers?.get?.("retry-after"));
  const base = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 300) : Math.min(15 * 2 ** attempt, 240);
  return base + Math.random() * 3;
}

/** Retries rate limits and overloads, waiting as asked; any other error is thrown straight away. */
async function withBackoff<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const retryable = e instanceof APIError && (e.status === 429 || e.status === 529 || (e.status ?? 0) >= 500);
      if (!retryable || attempt + 1 >= MAX_TRIES) throw e;
      await sleep(waitFor(e as APIError, attempt) * 1000);
    }
  }
}

// One call in flight at a time per process: a burst of parallel callers is what trips the limit.
let gate: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = gate.then(fn, fn);
  gate = run.catch(() => {});
  return run;
}

const SELLER_FETCH_BYTES = 1_500_000;

/** The seller's description from the listing page, or null. Never throws. */
export async function fetchSellerText(url: string | null | undefined): Promise<string | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; NotNewBot/1.0)", Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return sellerTextFromPage((await res.text()).slice(0, SELLER_FETCH_BYTES));
  } catch {
    return null;
  }
}

/** facts with the seller's text filled in from the listing page when none is stored. */
async function withSellerText(facts: FindFacts): Promise<FindFacts> {
  if (facts.sellerText || !facts.sellerUrl) return facts;
  return { ...facts, sellerText: await fetchSellerText(facts.sellerUrl) };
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
    sellerUrl: find.url ?? null,
  };
}

type Picture = { type: "image"; source: { type: "url"; url: string } };

/** System blocks: the fixed rules are cached, the voice (which varies per find) is not. */
function systemBlocks(p: { fixed: string; voice: string }) {
  return [
    { type: "text" as const, text: p.fixed, cache_control: { type: "ephemeral" as const } },
    { type: "text" as const, text: p.voice },
  ];
}

function userContent(text: string, imageUrl: string | null): string | ({ type: "text"; text: string } | Picture)[] {
  return imageUrl ? [{ type: "image", source: { type: "url", url: imageUrl } }, { type: "text", text }] : text;
}

export type Reply = { stop_reason: string | null; content: { type: string; text?: string }[] };

/**
 * Drops the sentences `bad` flags and keeps the rest, when enough is left to
 * stand as a description: at least two sentences and 90 characters, and no
 * more than half the sentences gone. Null when it can't be saved.
 */
export function withoutQuotesAndTitle(text: string, title: string): string {
  const titleWords = new Set(title.toLowerCase().match(/[a-z']+/g) ?? []);
  const own = ["my", "our", "we", "mine", "ours"].filter((w) => titleWords.has(w));
  let out = text.replace(/["“][^"”]{3,300}["”]/g, " ");
  for (const w of own) out = out.replace(new RegExp(`\\b${w}\\b`, "gi"), " ");
  return out;
}

export function repairSentences(text: string, bad: (sentence: string) => boolean): string | null {
  // Split only where a full stop is followed by a space and a new sentence: sentences() also splits "9.8" and "$1,200.50".
  const all = text.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/).map((x) => x.trim()).filter(Boolean);
  const kept = all.filter((x) => !bad(x));
  if (!kept.length || kept.length === all.length) return null;
  const out = kept.join(" ");
  if (kept.length < 2 || out.length < 90 || all.length - kept.length > all.length / 2) return null;
  return out;
}

/**
 * A model reply as description text, or why it should be thrown away (said back to the writer on the retry).
 * An invented number or quotation used to fail the whole reply; with `repair` (short descriptions) the
 * sentences that carry it are cut and the rest kept, if enough is left. The checks themselves are unchanged:
 * the text that comes out passes all of them.
 */
export function checkReply(res: Reply, facts: FindFacts, max: number, repair = max <= 900): { text: string } | { why: string } {
  if (res.stop_reason === "refusal") return { why: "refused" };
  let out = cleanDescription(
    res.content
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n"),
    max,
  );
  if (out.length < 20) return { why: "too short" };
  if (looksLikeMeta(out)) {
    console.error(`Description talked about the brief instead: ${out.slice(0, 80)}`);
    return { why: "it talked about these instructions instead of describing the item" };
  }
  // Quoted ad copy ("We recommend...") and a title like "My z Kronsztadtu" say "we" and "my" with no narrator behind them.
  const unquoted = withoutQuotesAndTitle(out, facts.title);
  if (looksLikeStory(unquoted)) {
    console.error(`Description told a story about a person: ${out.slice(0, 80)}`);
    return { why: "it told a story about a person (a narrator, a relative, a remembered scene)" };
  }
  const oddIn = (t: string) => unsupportedNumbers(quotesIn(t).filter((q) => isPhotoLettering(t, q)).reduce((x, q) => x.replace(q, " "), t), facts);
  let odd = oddIn(out);
  if (odd.length && repair) {
    const fixed = repairSentences(out, (x) => oddIn(x).length > 0);
    if (fixed && !oddIn(fixed).length) {
      out = fixed;
      odd = [];
    }
  }
  if (odd.length) {
    console.error(`Description used numbers the listing never gave (${odd.join(", ")}): ${out.slice(0, 60)}`);
    return { why: `it used numbers or dates that are not in the listing (${odd.join(", ")}); leave out production years and any figure the listing or seller's text does not state, including serial numbers and aperture or distance scale figures read off the photo (say in words that they are engraved)` };
  }
  let fake = invalidQuotes(out, facts);
  if (fake.length && repair) {
    const fixed = repairSentences(out, (x) => invalidQuotes(x, facts).length > 0);
    if (fixed && !invalidQuotes(fixed, facts).length && !oddIn(fixed).length) {
      out = fixed;
      fake = [];
    }
  }
  if (fake.length) {
    console.error(`Description quoted words the seller never wrote (${fake[0].slice(0, 40)}): ${out.slice(0, 60)}`);
    return { why: `it put words in quotation marks that the seller did not write ("${fake[0].slice(0, 60)}"); only quote the seller's exact words` };
  }
  if (copiesSeller(out, facts.sellerText)) {
    console.error(`Description copied the seller's text: ${out.slice(0, 80)}`);
    return { why: "it copied the seller's sentences; rewrite in your own words, changing the sentence structure and order (exact measurements, model names and other figures may stay exactly as the seller gave them), and quote only a short phrase" };
  }
  return { text: out };
}

/** The reply as text, or null when it should be thrown away. */
function acceptReply(res: Reply, facts: FindFacts, max: number): string | null {
  const r = checkReply(res, facts, max);
  return "text" in r ? r.text : null;
}

/** One description. `written` is false when it's the plain fallback. */
export async function writeDescription(
  facts: FindFacts,
  voice: Voice,
  imageUrl: string | null,
  featured?: { earlier: string | null },
): Promise<{ text: string; written: boolean }> {
  if (!descriptionsEnabled()) return { text: plainDescription(facts), written: false };
  facts = await withSellerText(facts);
  const fallback = { text: plainDescription(facts), written: false };

  const prompt = buildPrompt(facts, voice, featured);
  const system = systemBlocks(prompt);
  const { text } = prompt;
  let note = ""; // what was wrong with the first reply, told to the writer on the second try

  const full = () =>
    anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content: userContent(text + note, imageUrl) }],
    });

  // If the photo can't be fetched, or the model set in DESCRIPTION_MODEL
  // doesn't take one of the options above, try once with text alone.
  const plain = () =>
    anthropic().messages.create({
      model: MODEL,
      max_tokens: 4000,
      system,
      messages: [{ role: "user", content: text + note }],
    });

  try {
    // Two tries: a reply that narrates the brief, or copies the seller, is
    // thrown away rather than published.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await serial(() =>
        withBackoff(async () => {
          try {
            return await full();
          } catch (e) {
            if (!(e instanceof BadRequestError)) throw e;
            return await plain();
          }
        }),
      );
      const r = checkReply(res, facts, featured ? 2400 : 900);
      if ("text" in r) return { text: r.text, written: true };
      if (res.stop_reason === "refusal") return fallback;
      note = `\n\nYour previous reply was rejected because ${r.why}. Write the description again and fix that.`;
    }
    return fallback;
  } catch (e) {
    console.error("Description failed:", e instanceof Error ? e.message : e);
    return fallback;
  }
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
 * Descriptions for queued items, written when they're imported so the queue
 * and the bulk approver show real text. Approve keeps an item's description
 * (approveQueueItem in queue-actions.ts). Covers every QUEUED item with none
 * yet, so an item whose call failed last run is tried again on the next one;
 * a failed call leaves it empty, and Approve falls back as before.
 *
 * One Message Batch per run (a second, text-only one for items whose photo
 * couldn't be fetched), polled until it ends. Batches don't count against the
 * per-minute request limit the way hundreds of separate calls do.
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

  const jobs: BatchJob[] = [];
  let fetched = 0;
  for (const q of items) {
    const voice = rotateVoice(usage);
    usage.set(voice.id, (usage.get(voice.id) ?? 0) + 1);
    let facts = queueFacts(q);
    // Older items have no stored seller text: read it off the listing page, one at a time, and keep it.
    if (!facts.sellerText && facts.sellerUrl && fetched < SELLER_FETCH_PER_RUN) {
      fetched++;
      const text = await fetchSellerText(facts.sellerUrl);
      if (text) {
        facts = { ...facts, sellerText: text };
        await prisma.queueItem.updateMany({ where: { id: q.id, sellerText: null }, data: { sellerText: text } });
      }
    }
    jobs.push({ id: q.id, facts, voice, imageUrl: q.imageUrl || null });
  }

  const results = new Map<string, string | null>();
  const retryText: BatchJob[] = [];
  for (const [id, r] of await runBatch(jobs, false, opts.log)) {
    if (r === "retry-text") retryText.push(jobs.find((j) => j.id === id)!);
    else results.set(id, r);
  }
  if (retryText.length) {
    for (const [id, r] of await runBatch(retryText.map((j) => ({ ...j, imageUrl: null })), true, opts.log)) results.set(id, r === "retry-text" ? null : r);
  }

  // The batch gets one shot per item, so a reply the truth checks throw away
  // (a made-up year, a quote the seller never wrote) used to fail the item on
  // every later run too. writeDescription tries twice and tells the writer
  // what was wrong the second time; give each leftover item that chance.
  // An item that fails the batch and this retry (three replies in all) gets the
  // plain fallback now instead of being resubmitted every hour; describe-plain.ts
  // writes it properly later.
  const leftover = jobs.filter((j) => !results.get(j.id)).slice(0, RETRY_PER_RUN);
  const gaveUp = new Set<string>();
  for (const j of leftover) {
    const r = await writeDescription(j.facts, j.voice, j.imageUrl);
    results.set(j.id, r.text);
    if (!r.written) gaveUp.add(j.id);
  }
  if (leftover.length) opts.log?.(`  description retry: ${leftover.length - gaveUp.size} of ${leftover.length} recovered, ${gaveUp.size} left on the plain description`);

  for (const j of jobs) {
    const text = results.get(j.id) ?? null;
    if (!text) {
      tally.failed++;
      opts.log?.(`  description failed, will retry next run: ${j.facts.title.slice(0, 60)}`);
      continue;
    }
    // Only fill a blank: an item approved or written meanwhile is left alone.
    const r = await prisma.queueItem.updateMany({ where: { id: j.id, status: "QUEUED", description: null }, data: { description: text, voice: gaveUp.has(j.id) ? null : j.voice.id } });
    if (r.count) tally.written++;
  }
  return tally;
}

type BatchJob = { id: string; facts: FindFacts; voice: Voice; imageUrl: string | null };

const SELLER_FETCH_PER_RUN = 60;
const RETRY_PER_RUN = 120;
const BATCH_POLL_MS = 30_000;
const BATCH_MAX_WAIT_MS = (Number(process.env.DESCRIBE_BATCH_WAIT_MIN) || 90) * 60_000;

/** Submit one batch and wait for it. Maps each job id to its text, null (failed), or "retry-text" (photo refused). */
async function runBatch(jobs: BatchJob[], textOnly: boolean, log?: (line: string) => void): Promise<Map<string, string | null | "retry-text">> {
  const out = new Map<string, string | null | "retry-text">();
  if (!jobs.length) return out;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  try {
    const batch = await withBackoff(() =>
      anthropic().messages.batches.create({
        requests: jobs.map((j) => {
          const p = buildPrompt(j.facts, j.voice);
          return {
            custom_id: j.id,
            params: {
              model: MODEL,
              max_tokens: 4000,
              system: systemBlocks(p),
              messages: [{ role: "user" as const, content: userContent(p.text, j.imageUrl) }],
            },
          };
        }),
      }),
    );
    log?.(`  description batch ${batch.id}${textOnly ? " (text only)" : ""}: ${jobs.length} requests`);
    const deadline = Date.now() + BATCH_MAX_WAIT_MS;
    let status = batch;
    while (status.processing_status !== "ended") {
      if (Date.now() > deadline) {
        log?.(`  description batch ${batch.id} still running after ${BATCH_MAX_WAIT_MS / 60_000} min; left to finish, items retried next run`);
        return out;
      }
      await sleep(BATCH_POLL_MS);
      status = await withBackoff(() => anthropic().messages.batches.retrieve(batch.id));
    }
    for await (const r of await withBackoff(() => anthropic().messages.batches.results(batch.id))) {
      const j = byId.get(r.custom_id);
      if (!j) continue;
      if (r.result.type === "succeeded") out.set(j.id, acceptReply(r.result.message, j.facts, 900));
      else if (r.result.type === "errored" && !textOnly && j.imageUrl && r.result.error.error.type === "invalid_request_error") out.set(j.id, "retry-text");
      else out.set(j.id, null);
    }
  } catch (e) {
    log?.(`  description batch failed: ${e instanceof Error ? e.message : e}`);
  }
  return out;
}

type QueueFacts = {
  title: string; category: string; categoryRef: { label: string } | null; source: SourceSite; url: string; sourceName: string | null;
  eraYear: number | null; priceUsd: number | null; location: string | null; priceText: string | null; sellerText: string | null; imageUrl: string;
};

export function queueFacts(q: QueueFacts): FindFacts {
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
  return writeDescription(queueFacts(q), voice, q.imageUrl || null);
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
