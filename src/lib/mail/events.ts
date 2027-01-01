/**
 * What an SES bounce or complaint event means for us. SES sends these through SNS, either as
 * configuration-set events (`eventType`) or as identity notifications (`notificationType`).
 * Only permanent bounces and complaints suppress an address: a mailbox-full or a temporary
 * failure may clear up.
 */
import type { SuppressionReason } from "./suppression";

export type SuppressionAction = { email: string; reason: SuppressionReason; detail: string };

type Recipient = { emailAddress?: string };
type SesEvent = {
  eventType?: string;
  notificationType?: string;
  bounce?: { bounceType?: string; bounceSubType?: string; bouncedRecipients?: Recipient[] };
  complaint?: { complaintFeedbackType?: string; complainedRecipients?: Recipient[] };
};

export function suppressionsFromEvent(raw: string): SuppressionAction[] {
  let e: SesEvent;
  try {
    e = JSON.parse(raw);
  } catch {
    return [];
  }
  const kind = (e.eventType ?? e.notificationType ?? "").toLowerCase();
  const out: SuppressionAction[] = [];
  if (kind === "bounce" && e.bounce?.bounceType === "Permanent") {
    for (const r of e.bounce.bouncedRecipients ?? [])
      if (r.emailAddress) out.push({ email: r.emailAddress, reason: "BOUNCE", detail: `permanent bounce: ${e.bounce.bounceSubType ?? "unknown"}` });
  }
  if (kind === "complaint") {
    for (const r of e.complaint?.complainedRecipients ?? [])
      if (r.emailAddress) out.push({ email: r.emailAddress, reason: "COMPLAINT", detail: `complaint: ${e.complaint?.complaintFeedbackType ?? "unspecified"}` });
  }
  return out;
}
