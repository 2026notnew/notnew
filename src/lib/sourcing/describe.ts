/**
 * Writes a find's description in one of the voices in voices.ts. One short
 * model call per item: when it's imported into the queue (describeQueued), when
 * you approve one that has none, or when you ask for a rewrite. Without ANTHROPIC_API_KEY, or if a call fails, the
 * find gets a plain one-line description you can edit before posting.
 */
import Anthropic, { BadRequestError } from "@anthropic-ai/sdk";
import type { SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sourceLabel } from "@/lib/categories";
import { snapshotOf } from "@/lib/find-snapshot";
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

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 60_000, maxRetries: 2 });
  return client;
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
  };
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

  const { system, text } = buildPrompt(facts, voice, featured);

  const full = () =>
    anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      messages: [
        {
          role: "user",
          content: imageUrl
            ? [
                { type: "image", source: { type: "url", url: imageUrl } },
                { type: "text", text },
              ]
            : [{ type: "text", text }],
        },
      ],
    });

  // If the photo can't be fetched, or the model set in DESCRIPTION_MODEL
  // doesn't take one of the options above, try once with text alone.
  const plain = () =>
    anthropic().messages.create({
      model: MODEL,
      max_tokens: 4000,
      system,
      messages: [{ role: "user", content: text }],
    });

  try {
    // Two tries: a reply that narrates the brief instead of writing it is
    // thrown away rather than published.
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: { stop_reason: string | null; content: { type: string; text?: string }[] };
      try {
        res = await full();
      } catch (e) {
        if (!(e instanceof BadRequestError)) throw e;
        res = await plain();
      }
      if (res.stop_reason === "refusal") return fallback;
      const out = cleanDescription(
        res.content
          .filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("\n"),
        featured ? 2400 : 900,
      );
      if (out.length < 20) return fallback;
      if (!looksLikeMeta(out)) return { text: out, written: true };
      console.error(`Description talked about the brief instead (try ${attempt + 1}): ${out.slice(0, 80)}`);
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
 */
export async function describeQueued(opts: { limit?: number; concurrency?: number; log?: (line: string) => void } = {}): Promise<{ written: number; failed: number }> {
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

  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) {
      const q = items[i];
      const voice = rotateVoice(usage);
      usage.set(voice.id, (usage.get(voice.id) ?? 0) + 1);
      const { text, written } = await writeQueueDescription(q, voice);
      if (!written) {
        tally.failed++;
        opts.log?.(`  description failed, will retry next run: ${q.title.slice(0, 60)}`);
        continue;
      }
      // Only fill a blank: an item approved or written meanwhile is left alone.
      const r = await prisma.queueItem.updateMany({ where: { id: q.id, status: "QUEUED", description: null }, data: { description: text, voice: voice.id } });
      if (r.count) tally.written++;
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 4 }, worker));
  return tally;
}

type QueueFacts = {
  title: string; category: string; categoryRef: { label: string } | null; source: SourceSite; url: string; sourceName: string | null;
  eraYear: number | null; priceUsd: number | null; location: string | null; priceText: string | null; sellerText: string | null; imageUrl: string;
};

/** One queued item's description in `voice`; writes nothing. */
export function writeQueueDescription(q: QueueFacts, voice: Voice) {
  const facts = factsOf({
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
  return writeDescription(facts, voice, q.imageUrl || null);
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
