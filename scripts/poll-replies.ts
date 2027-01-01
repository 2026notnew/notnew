/**
 * Post the emailed replies waiting in SES's inbound bucket as messages on the site.
 *
 *   tsx scripts/poll-replies.ts [--dry]
 *
 * Env: MAIL_INBOUND_BUCKET (required; notnew-mail-152160818939), MAIL_INBOUND_PREFIX (default reply/),
 * MESSAGE_REPLY_DOMAIN and MESSAGE_TOKEN_SECRET (the reply addresses), DATABASE_URL, AWS credentials
 * from the default chain. With no bucket set it does nothing, so it is safe to leave in cron.
 * A reply that is posted or refused for good is deleted from the bucket; a failure is kept and retried.
 */
import { prisma } from "@/lib/prisma";
import { S3ReplyStore } from "@/lib/messaging/s3-inbound";
import { parseInbound } from "@/lib/messaging/inbound-mime";
import { handleInboundReply } from "@/lib/messaging/inbound-handler";
import { relayMessage } from "@/lib/messaging/relay-db";

async function main() {
  const bucket = process.env.MAIL_INBOUND_BUCKET;
  if (!bucket) return console.log("replies: MAIL_INBOUND_BUCKET not set, nothing to do");
  const dry = process.argv.includes("--dry");
  const store = new S3ReplyStore(bucket, process.env.MAIL_INBOUND_PREFIX || "reply/");
  const keys = await store.list();
  const tally = { posted: 0, held: 0, rejected: 0, retry: 0 };
  for (const { key, size } of keys) {
    let outcome: { status: "posted" | "rejected" | "retry"; reason?: string; held?: boolean };
    try {
      const raw = size > 1_000_000 ? null : await store.read(key);
      if (!raw) outcome = { status: "rejected", reason: "too large" };
      else {
        const parsed = await parseInbound(raw, key);
        if ("rejected" in parsed) outcome = { status: "rejected", reason: parsed.rejected };
        else if (dry) {
          console.log(`  ${key} · would handle · from ${parsed.mail.from}`);
          continue;
        } else outcome = await handleInboundReply(prisma, parsed.mail, relayMessage);
      }
    } catch (e) {
      outcome = { status: "retry", reason: e instanceof Error ? e.message : String(e) };
    }
    if (outcome.status !== "posted") tally[outcome.status]++;
    else if (outcome.held) tally.held++;
    else tally.posted++;
    console.log(`  ${key} · ${outcome.status}${outcome.status === "posted" ? (outcome.held ? " (held for staff)" : "") : ` · ${outcome.reason}`}`);
    if (!dry && outcome.status !== "retry") await store.remove(key);
  }
  console.log(`${new Date().toISOString()} replies: ${keys.length} waiting · posted ${tally.posted} · held ${tally.held} · refused ${tally.rejected} · will retry ${tally.retry}${dry ? " (dry: nothing deleted)" : ""}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
