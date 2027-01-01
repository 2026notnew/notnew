/**
 * Checking that a web request really came from Amazon SNS. SNS signs every message with a
 * certificate it publishes; we fetch that certificate only from an SNS address, and the message is
 * trusted only if the signature matches the fields it carries. The bounce and complaint webhook
 * is open to the internet (SNS cannot enter a password), so this check is what protects it.
 */
import { createVerify } from "node:crypto";

export type SnsMessage = {
  Type: "Notification" | "SubscriptionConfirmation" | "UnsubscribeConfirmation";
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
};

const NOTIFICATION_KEYS = ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] as const;
const CONFIRMATION_KEYS = ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"] as const;

/** The exact text SNS signed: each present field as "Name\nValue\n", in a fixed order. */
export function stringToSign(m: SnsMessage): string {
  const keys = m.Type === "Notification" ? NOTIFICATION_KEYS : CONFIRMATION_KEYS;
  const rec = m as unknown as Record<string, string | undefined>;
  return keys.filter((k) => rec[k] !== undefined).map((k) => `${k}\n${rec[k]}\n`).join("");
}

/** Only https addresses on SNS's own hosts may be fetched (certificate, subscribe link). */
export function isSnsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** True if `signature` (base64) is a valid signature of the message by the given certificate or public key (PEM). */
export function verifyWithCertificate(m: SnsMessage, certPem: string): boolean {
  const algo = m.SignatureVersion === "1" ? "RSA-SHA1" : m.SignatureVersion === "2" ? "RSA-SHA256" : null;
  if (!algo || typeof m.Signature !== "string") return false;
  try {
    return createVerify(algo).update(stringToSign(m), "utf8").verify(certPem, m.Signature, "base64");
  } catch {
    return false;
  }
}

const certCache = new Map<string, string>();

async function fetchCertificate(url: string): Promise<string | null> {
  if (!isSnsUrl(url) || !url.endsWith(".pem")) return null;
  const hit = certCache.get(url);
  if (hit) return hit;
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) return null;
  const pem = await r.text();
  if (!pem.includes("BEGIN CERTIFICATE") || pem.length > 20_000) return null;
  certCache.set(url, pem);
  return pem;
}

/** The whole check for a request body: shape, signing address, signature. */
export async function verifySnsMessage(m: SnsMessage): Promise<boolean> {
  if (!m || typeof m.Message !== "string" || typeof m.SigningCertURL !== "string") return false;
  const pem = await fetchCertificate(m.SigningCertURL);
  return pem ? verifyWithCertificate(m, pem) : false;
}
