import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSender, messageSender, PreviewMailProvider } from "../src/lib/messaging/mail.ts";
import { replyAddress, parseReplyAddress } from "../src/lib/messaging/reply-address.ts";
import { stripQuotedReply, REPLY_MARKER } from "../src/lib/messaging/inbound.ts";
import { checkMessage, messageRateLimited } from "../src/lib/messaging/guard.ts";
import { buildRelayEmail, relayEmail } from "../src/lib/messaging/relay.ts";

process.env.MESSAGE_TOKEN_SECRET = "test-secret-0123456789";
delete process.env.MESSAGES_FROM;
delete process.env.MESSAGE_REPLY_DOMAIN;

const base = {
  siteName: "NotNew",
  conversationId: "ckconv1abc",
  recipient: { id: "ckuser9xyz", email: "seller@example.com", emailMessages: true },
  senderName: "buyer42",
  listingTitle: "1962 Gibson ES-335 <script>",
  threadUrl: "https://notnew.test/account/messages/ckconv1abc",
  settingsUrl: "https://notnew.test/account",
  unsubscribeUrl: "https://notnew.test/messages/off?t=abc",
  body: "Is it still available? <b>x</b>",
  replyByEmail: true,
};

test("mail goes out from hello@ on the site domain, never the althewops identity", () => {
  assert.equal(messageSender(), "hello@notnew.com");
  assert.throws(() => assertSender("admin@althewops.com"));
  assert.throws(() => assertSender("al.adami@gmail.com"));
  assert.throws(() => assertSender("not an address"));
  process.env.MESSAGES_FROM = "admin@althewops.com";
  assert.throws(() => messageSender());
  delete process.env.MESSAGES_FROM;
});

test("reply addresses round-trip and reject tampering", () => {
  const a = replyAddress("ckconv1abc", "ckuser9xyz");
  assert.match(a, /^hello\+ckconv1abc-ckuser9xyz-[0-9a-f]{12}@notnew\.com$/);
  assert.deepEqual(parseReplyAddress(a), { conversationId: "ckconv1abc", recipientId: "ckuser9xyz" });
  assert.deepEqual(parseReplyAddress(`Chris <${a.toUpperCase()}>`), { conversationId: "ckconv1abc", recipientId: "ckuser9xyz" });
  assert.equal(parseReplyAddress(a.replace("ckuser9xyz", "ckuserOTHER")), null);
  assert.equal(parseReplyAddress(a.replace("ckconv1abc", "ckconv2abc")), null);
  assert.equal(parseReplyAddress("hello@notnew.com"), null);
  assert.equal(parseReplyAddress(a.replace("@notnew.com", "@example.com")), null);
});

test("reply addresses need a real secret", () => {
  const was = process.env.MESSAGE_TOKEN_SECRET;
  delete process.env.MESSAGE_TOKEN_SECRET;
  assert.throws(() => replyAddress("a", "b"));
  process.env.MESSAGE_TOKEN_SECRET = was;
});

test("stripQuotedReply keeps only what was typed", () => {
  assert.equal(stripQuotedReply("Yes, $400 works.\n\nOn Tue, Dec 30, 2026 at 9:01 AM Chris <x@y.com> wrote:\n> Is it available?"), "Yes, $400 works.");
  assert.equal(stripQuotedReply(`Sure.\n\n${REPLY_MARKER}\n\nbuyer42 wrote about it`), "Sure.");
  assert.equal(stripQuotedReply("Thanks!\n\nSent from my iPhone\n\nOn Dec 30 wrote:"), "Thanks!");
  assert.equal(stripQuotedReply("Okay\n-- \nChris\n555-1234"), "Okay");
  assert.equal(stripQuotedReply("Line one\nLine two\n> quoted tail"), "Line one\nLine two");
  assert.equal(stripQuotedReply("On Tue, Dec 30, 2026 at 9:01 AM Someone Long Name\n<x@y.com> wrote:\n> hi\nreal"), "");
  assert.equal(stripQuotedReply("x".repeat(5000)).length, 2000);
});

test("checkMessage holds links and scam phrases, refuses empty and long", () => {
  assert.deepEqual(checkMessage("Is the amp still available?"), { ok: true, hold: null });
  assert.equal(checkMessage("   ").ok, false);
  assert.equal(checkMessage("a".repeat(2001)).ok, false);
  assert.match(checkMessage("see https://evil.example/x").hold, /^M1/);
  assert.match(checkMessage("I will pay by Western Union").hold, /M2/);
  assert.match(checkMessage("my shipping agent will collect it").hold, /M2/);
  assert.equal(checkMessage("I can pay with Venmo or Zelle").hold, null);
  assert.equal(checkMessage("Do you take PayPal?").hold, null);
});

test("rate limits", () => {
  assert.equal(messageRateLimited(0, 0), null);
  assert.ok(messageRateLimited(10, 0));
  assert.ok(messageRateLimited(0, 30));
});

test("relay email: addressing, escaping, safety copy, no real addresses", () => {
  const m = buildRelayEmail(base);
  assert.equal(m.from, "hello@notnew.com");
  assert.equal(m.to, "seller@example.com");
  assert.match(m.replyTo, /^hello\+.+@notnew\.com$/);
  assert.ok(m.text.startsWith(REPLY_MARKER));
  assert.ok(!m.html.includes("<script>") && !m.html.includes("<b>x</b>"));
  assert.match(m.text, /never handles payment/);
  assert.ok(!m.text.includes("buyer@") );
  assert.ok(m.headers["List-Unsubscribe"].includes("messages/off"));
});

test("relay email with reply-by-email off points at the site and sets no plus address", () => {
  const m = buildRelayEmail({ ...base, replyByEmail: false });
  assert.equal(m.replyTo, "hello@notnew.com");
  assert.ok(!m.text.includes(REPLY_MARKER));
  assert.match(m.text, /Open the conversation on the site to reply/);
});

test("relayEmail skips recipients who turned emails off, and reports provider failures", async () => {
  const sent = [];
  const ok = { name: "fake", send: async (m) => (sent.push(m), { id: "1" }) };
  assert.deepEqual(await relayEmail({ ...base, recipient: { ...base.recipient, emailMessages: false } }, ok), { status: "off" });
  assert.equal(sent.length, 0);
  assert.deepEqual(await relayEmail(base, ok), { status: "sent", id: "1" });
  const bad = { name: "fake", send: async () => { throw new Error("smtp down"); } };
  assert.deepEqual(await relayEmail(base, bad), { status: "failed", error: "smtp down" });
});

test("the preview provider writes files and reports 'preview'", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nn-mail-"));
  const r = await relayEmail(base, new PreviewMailProvider(dir));
  assert.equal(r.status, "preview");
  const files = readdirSync(dir);
  assert.equal(files.length, 2);
  assert.match(readFileSync(join(dir, files.find((f) => f.endsWith(".txt"))), "utf8"), /^From: hello@notnew.com/);
});
