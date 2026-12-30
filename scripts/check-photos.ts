/**
 * Nightly photo check: asks each approved find's photo URL whether it still loads, and
 * unpublishes finds whose photos have failed two nights in a row. A plain script: no AI,
 * no cost. Runs anywhere with DATABASE_URL and Node (Minimalist's launchd today, a
 * scheduled job on AWS later).
 *
 *   tsx scripts/check-photos.ts                 dry run (the default): checks, prints, writes nothing
 *   tsx scripts/check-photos.ts --apply         counts the night, unpublishes, writes the undo file, mails on change
 *   tsx scripts/check-photos.ts --undo FILE     puts back what an --apply run unpublished (FILE = its undo json)
 *   --all                                       check every approved find, not only hotlinked ones (weekly slice)
 *   --limit N                                   only the first N finds (testing)
 *
 * Which finds: approved, with a photo, whose images[] is empty (the photo is still hotlinked
 * from the seller's site). Finds with our own copy (images[] set) are only checked with --all.
 * Rules (src/lib/photo-check.ts, docs/photo-check.md): fail = 404/403/410, HTML or "{}", a
 * file under 1 KB; timeouts, resets, 429 and 5xx = inconclusive (three nights in a row count
 * as one failure); a find is only bad when none of its photos loads; two failing nights in a
 * row unpublish (status PENDING, featured cleared, ModerationLog row, bulkId photo-check-DATE).
 *
 * Env: DATABASE_URL; SITE_URL (sent as Referer); PHOTO_CHECK_STATE (default
 * ~/notnew-server/state/photo-check.json); PHOTO_CHECK_OUT (default ~/notnew-server/logs/photo-check);
 * PHOTO_CHECK_MAIL_TO (default 2026notnew@gmail.com); ALERTS_FROM (SES sender; without it the
 * mail is written to the out folder instead, as the data checks do).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { prisma } from "@/lib/prisma";
import { assertSender, NOTNEW_MAIL_IDENTITY } from "@/lib/messaging/mail";
import { findVerdict, judge, nextState, type FindState, type Probe, type Verdict } from "@/lib/photo-check";

const HOME = process.env.HOME ?? ".";
const STATE = process.env.PHOTO_CHECK_STATE ?? join(HOME, "notnew-server", "state", "photo-check.json");
const OUT = process.env.PHOTO_CHECK_OUT ?? join(HOME, "notnew-server", "logs", "photo-check");
const SITE = process.env.SITE_URL ?? "http://10.0.10.110:3000";
const MAIL_TO = process.env.PHOTO_CHECK_MAIL_TO ?? NOTNEW_MAIL_IDENTITY;
const ACTOR = "photo-check";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HOST_GAP_MS = 1000; // one request a second per host
const TIMEOUT_MS = 10_000;

const arg = (f: string) => {
  const i = process.argv.indexOf(f);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const night = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

async function probe(url: string): Promise<{ probe: Probe; note: string }> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Referer: SITE, Range: "bytes=0-1023", Accept: "image/*,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const buf = new Uint8Array(await res.arrayBuffer()).slice(0, 1024);
    const range = res.headers.get("content-range")?.match(/\/(\d+)$/);
    const len = Number(res.headers.get("content-length"));
    const totalBytes = range ? Number(range[1]) : res.status === 206 ? null : Number.isFinite(len) && len > 0 ? len : null;
    return {
      probe: { status: res.status, contentType: res.headers.get("content-type"), bytes: buf, totalBytes },
      note: String(res.status),
    };
  } catch (e) {
    const name = (e as Error).name === "TimeoutError" ? "timeout" : "no answer";
    return { probe: { status: null, contentType: null, bytes: null, totalBytes: null }, note: name };
  }
}

function loadState(): Record<string, FindState> {
  return existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
}
function save(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2));
}

async function undo(file: string) {
  const run = JSON.parse(readFileSync(file, "utf8")) as { bulkId: string; finds: { id: string; status: string; featured: boolean }[] };
  let back = 0;
  await prisma.$transaction(async (tx) => {
    for (const f of run.finds) {
      const r = await tx.find.updateMany({
        where: { id: f.id, status: "PENDING" },
        data: { status: f.status as never, featured: f.featured },
      });
      back += r.count;
    }
    await tx.moderationLog.deleteMany({ where: { bulkId: run.bulkId, actorName: ACTOR } });
  });
  console.log(`Undo ${run.bulkId}: ${back} of ${run.finds.length} finds put back (the rest were no longer PENDING).`);
}

async function main() {
  const undoFile = arg("--undo");
  if (undoFile) return undo(undoFile);

  const apply = process.argv.includes("--apply");
  const all = process.argv.includes("--all");
  const limit = Number(arg("--limit") ?? 0) || undefined;
  console.log(`${apply ? "APPLY" : "DRY RUN"} photo check, night ${night}${all ? ", all finds" : ", hotlinked finds"}`);

  const finds = await prisma.find.findMany({
    where: { status: "APPROVED", hasPhoto: true, ...(all ? {} : { images: { isEmpty: true } }) },
    select: { id: true, title: true, sourceName: true, sourceSite: true, category: true, featured: true, images: true, sourceImages: true },
    orderBy: { id: "asc" },
    take: limit,
  });

  // Every URL of every find, queued per host so each shop is asked at most once a second.
  type Job = { findId: string; url: string };
  const byHost = new Map<string, Job[]>();
  for (const f of finds) {
    const urls = (f.images.length ? f.images : f.sourceImages).filter((u) => /^https?:\/\//i.test(u));
    for (const url of urls) {
      const h = new URL(url).hostname;
      byHost.set(h, [...(byHost.get(h) ?? []), { findId: f.id, url }]);
    }
  }
  const verdicts = new Map<string, { v: Verdict; note: string }[]>();
  await Promise.all(
    [...byHost.values()].map(async (jobs) => {
      for (const j of jobs) {
        const r = await probe(j.url);
        const list = verdicts.get(j.findId) ?? [];
        list.push({ v: judge(r.probe), note: r.note });
        verdicts.set(j.findId, list);
        await sleep(HOST_GAP_MS);
      }
    }),
  );

  const state = loadState();
  const next: Record<string, FindState> = {};
  const toUnpublish: typeof finds = [];
  const newlyFailing: string[] = [];
  const watching: string[] = [];
  let recovered = 0;
  for (const f of finds) {
    const vs = verdicts.get(f.id) ?? [];
    const verdict = findVerdict(vs.map((x) => x.v));
    const note = vs.find((x) => x.v !== "ok")?.note ?? "";
    const step = nextState(state[f.id] ?? null, verdict, night, note);
    if (step.state) next[f.id] = step.state;
    if (step.action === "unpublish") toUnpublish.push(f);
    else if (step.action === "watch") {
      watching.push(f.id);
      if (!state[f.id]) newlyFailing.push(f.id);
    }
    if (verdict === "ok" && state[f.id]) recovered++;
  }
  // Finds we did not look at tonight (unpublished by hand, now with our own copy, ...) drop out of the state.
  console.log(`Checked ${finds.length} finds on ${byHost.size} hosts: ${watching.length} being watched, ${toUnpublish.length} to unpublish, ${recovered} recovered.`);

  const title = (id: string) => finds.find((f) => f.id === id)!;
  const lines = [
    ...toUnpublish.map((f) => `UNPUBLISH  ${f.id}  ${f.sourceName ?? f.sourceSite}  ${f.category}  ${f.title}  (${next[f.id]?.lastStatus})`),
    ...watching.map((id) => `WATCH      ${id}  ${title(id).sourceName ?? title(id).sourceSite}  ${title(id).title}  (${next[id].fails} failing, ${next[id].doubts} doubtful: ${next[id].lastStatus})`),
  ];
  console.log(lines.join("\n"));

  if (!apply) {
    console.log("Dry run: nothing written. Run with --apply to count tonight and unpublish.");
    return;
  }

  const bulkId = `photo-check-${night}`;
  if (toUnpublish.length) {
    const changed: { id: string; status: string; featured: boolean }[] = [];
    await prisma.$transaction(async (tx) => {
      for (const f of toUnpublish) {
        const r = await tx.find.updateMany({ where: { id: f.id, status: "APPROVED" }, data: { status: "PENDING", featured: false } });
        if (!r.count) continue;
        changed.push({ id: f.id, status: "APPROVED", featured: f.featured });
        await tx.moderationLog.create({
          data: {
            actorName: ACTOR, action: "unpublish", kind: "find", itemId: f.id, title: f.title,
            shop: f.sourceName ?? String(f.sourceSite), ruleId: "photo-check", bulkId,
            reason: `Photo failed ${next[f.id]?.fails ?? 2} nights in a row (${next[f.id]?.lastStatus})`,
          },
        });
        delete next[f.id];
      }
    });
    const undoPath = join(OUT, `${bulkId}.undo.json`);
    save(undoPath, { bulkId, night, finds: changed });
    console.log(`Unpublished ${changed.length}. Undo: tsx scripts/check-photos.ts --undo ${undoPath}`);
  }
  save(STATE, next);

  // Mail only when something changed tonight: a find unpublished, or a photo that started failing.
  if (toUnpublish.length || newlyFailing.length) {
    const subject = `NotNew photo check: ${toUnpublish.length} unpublished, ${newlyFailing.length} newly failing`;
    const body = [
      `Photo check, night ${night}`,
      `Unpublished (failed ${2} nights running): ${toUnpublish.length}`,
      `Started failing tonight (will be unpublished tomorrow if still failing): ${newlyFailing.length}`,
      `Recovered: ${recovered}`,
      "",
      ...lines,
      "",
      toUnpublish.length ? `Undo: tsx scripts/check-photos.ts --undo ${join(OUT, `${bulkId}.undo.json`)}` : "",
    ].join("\n");
    if (process.env.ALERTS_FROM) {
      const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
      await new SESv2Client({ region: process.env.AWS_REGION }).send(
        new SendEmailCommand({
          FromEmailAddress: assertSender(process.env.ALERTS_FROM),
          Destination: { ToAddresses: [MAIL_TO] },
          Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: body } } } },
        }),
      );
    } else {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, `email-preview-${night}.txt`), `To: ${MAIL_TO}\nSubject: ${subject}\n\n${body}`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
