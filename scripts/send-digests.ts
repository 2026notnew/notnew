/**
 * The new-finds email: everyone whose digest is due gets one, then what it
 * listed is recorded (AlertSent) so the next one starts fresh.
 * Run daily at 19:00 PT by deploy/com.notnew.alerts.plist.
 *
 *   --dry            build and print, send nothing, record nothing
 *   --preview DIR    write each email to DIR instead of sending (and record nothing)
 *   --user EMAIL     only this person, due or not
 *
 * Everyone with the email on is checked every evening: a saved find ending
 * within 48 hours gets a short heads-up even when the regular email isn't due.
 *
 * Links use SITE_URL, else https://<the IP in caddy/current-ip>, else localhost.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function siteUrl(): string {
  if (process.env.SITE_URL) return process.env.SITE_URL;
  const ipFile = join(process.env.HOME ?? ".", "notnew-server", "caddy", "current-ip");
  const ip = existsSync(ipFile) ? readFileSync(ipFile, "utf8").trim() : "";
  return /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? `https://${ip}` : "http://localhost:3000";
}

async function main() {
  const arg = (f: string) => {
    const i = process.argv.indexOf(f);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const dry = process.argv.includes("--dry");
  const previewDir = arg("--preview");
  const only = arg("--user")?.toLowerCase();
  const { prisma } = await import("../src/lib/prisma");
  const { recipients, buildDigest, newToken } = await import("../src/lib/alerts/digest");
  const { sendDigest } = await import("../src/lib/alerts/send");
  const { SITE_NAME } = await import("../src/lib/site");

  const now = new Date();
  let list = await recipients(prisma, now);
  const offDay = list.filter((w) => !w.due).length;
  if (only) {
    // A named person is sent to even when not due; frequency defaults to daily for the lookback.
    const u = await prisma.user.findFirst({
      where: { email: { equals: only, mode: "insensitive" } },
      select: { id: true, email: true, preference: true, favoriteCategories: true, mutedCategories: true },
    });
    if (!u) throw new Error(`no user ${only}`);
    let token = u.preference?.alertToken ?? null;
    if (!token && !dry) {
      token = newToken();
      await prisma.userPreference.upsert({ where: { userId: u.id }, create: { userId: u.id, alertToken: token }, update: { alertToken: token } });
    }
    list = [{
      userId: u.id,
      due: true,
      email: u.email,
      frequency: u.preference?.alertFrequency === "WEEKLY" ? "WEEKLY" : "DAILY",
      token: token ?? "preview",
      currency: u.preference?.currency ?? null,
      favorites: u.favoriteCategories.map((f) => f.categoryKey),
      muted: u.mutedCategories.map((m) => m.categoryKey),
    }];
  }
  const url = siteUrl();
  const tally = { sent: 0, previewed: 0, empty: 0, failed: 0, suppressed: 0 };
  for (const who of list) {
    const built = await buildDigest(prisma, who, url, SITE_NAME, now);
    if (!built) {
      tally.empty++;
      if (who.due) console.log(`  nothing new · ${who.email}`);
      continue;
    }
    const n = built.sent.length;
    if (dry) {
      tally.previewed++;
      console.log(`  would send ${n} · ${who.email} · ${built.digest.subject}`);
      continue;
    }
    try {
      const r = await sendDigest(who.email, built.digest, { previewDir });
      if (r.via === "preview") {
        tally.previewed++;
        console.log(`  preview ${n} · ${who.email} · ${r.path}`);
        continue; // a preview isn't a send: nothing recorded, so the real one still has these finds
      }
      if (r.via === "suppressed") {
        tally.suppressed++;
        console.log(`  suppressed (bounced or complained) · ${who.email}`);
        continue;
      }
      await prisma.$transaction([
        prisma.alertSent.createMany({ data: built.sent.map((s) => ({ userId: who.userId, ...s })), skipDuplicates: true }),
        // A heads-up on an off day mustn't push back the regular email.
        ...(who.due ? [prisma.userPreference.update({ where: { userId: who.userId }, data: { alertLastSentAt: now } })] : []),
      ]);
      tally.sent++;
      console.log(`  sent ${n} · ${who.email} · ${r.messageId}`);
    } catch (e) {
      tally.failed++;
      console.log(`  FAILED · ${who.email} · ${(e as Error).message}`);
    }
  }
  console.log(`${now.toISOString()} digests: ${list.length - offDay} due, ${offDay} checked for ending saves · sent ${tally.sent} · previewed ${tally.previewed} · nothing new ${tally.empty} · suppressed ${tally.suppressed} · failed ${tally.failed}`);
  await prisma.$disconnect();
  if (tally.failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
