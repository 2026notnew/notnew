import { prisma } from "@/lib/prisma";
import { isSnsUrl, verifySnsMessage, type SnsMessage } from "@/lib/mail/sns";
import { suppressionsFromEvent } from "@/lib/mail/events";
import { suppress, normalizeEmail } from "@/lib/mail/suppression";

/*
 * Amazon SNS posts SES bounce and complaint events here. Off (404) until SES_SNS_TOPIC_ARN is set.
 * Open past the site password (see proxy.ts) because SNS cannot enter one; what protects it is the
 * signature check and the topic check. A permanent bounce or a complaint suppresses the address;
 * a complaint also turns off that member's new-finds and message emails. Not indexed, not linked.
 */

const MAX_BYTES = 256 * 1024;

export async function POST(req: Request) {
  const topic = process.env.SES_SNS_TOPIC_ARN;
  if (!topic) return new Response("not found", { status: 404 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return new Response("too large", { status: 413 });
  let m: SnsMessage;
  try {
    m = JSON.parse(text);
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (m.TopicArn !== topic || !(await verifySnsMessage(m))) return new Response("forbidden", { status: 403 });

  if (m.Type === "SubscriptionConfirmation") {
    if (!m.SubscribeURL || !isSnsUrl(m.SubscribeURL)) return new Response("bad request", { status: 400 });
    const r = await fetch(m.SubscribeURL, { signal: AbortSignal.timeout(5000) });
    return new Response(r.ok ? "subscribed" : "confirm failed", { status: r.ok ? 200 : 502 });
  }
  if (m.Type !== "Notification") return new Response("ok");

  for (const a of suppressionsFromEvent(m.Message)) {
    await suppress(prisma, a.email, a.reason, a.detail);
    if (a.reason === "COMPLAINT") {
      const u = await prisma.user.findFirst({ where: { email: { equals: normalizeEmail(a.email), mode: "insensitive" } }, select: { id: true } });
      if (u) await prisma.userPreference.updateMany({ where: { userId: u.id }, data: { alertFrequency: "OFF", emailMessages: false } });
    }
  }
  return new Response("ok");
}
