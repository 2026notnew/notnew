/**
 * A raw email (as SES stores it in S3) to the fields the reply handler needs. SES stamps its own
 * verdicts into the headers; only a message that passed the spam and virus scans and was
 * authenticated (DKIM or SPF) is accepted, because the sender's address is what proves who it is.
 */
import { simpleParser } from "mailparser";
import type { InboundMail } from "./inbound";

export type ParsedInbound = { mail: InboundMail } | { rejected: string };

const verdict = (h: Map<string, unknown>, name: string) => String(h.get(name) ?? "").trim().toUpperCase();

export async function parseInbound(raw: Buffer, id: string): Promise<ParsedInbound> {
  const p = await simpleParser(raw);
  if (verdict(p.headers, "x-ses-spam-verdict") !== "PASS") return { rejected: "failed the spam scan" };
  if (verdict(p.headers, "x-ses-virus-verdict") !== "PASS") return { rejected: "failed the virus scan" };
  if (verdict(p.headers, "x-ses-dkim-verdict") !== "PASS" && verdict(p.headers, "x-ses-spf-verdict") !== "PASS") return { rejected: "sender not authenticated" };
  const from = p.from?.value?.[0]?.address;
  if (!from) return { rejected: "no sender address" };
  const addrs = (f: typeof p.to) => (Array.isArray(f) ? f : f ? [f] : []).flatMap((x) => x.value.map((v) => v.address ?? ""));
  const to = [...addrs(p.to), ...addrs(p.cc)].filter(Boolean);
  return { mail: { messageId: id, from, to, text: p.text ?? "" } };
}
