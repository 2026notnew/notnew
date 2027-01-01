import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import { mailCredentials } from "../src/lib/mail/aws.ts";
import { mailAddresses } from "../src/lib/mail/addresses.ts";
import { formatFrom, buildSendCommand } from "../src/lib/mail/ses.ts";
import { stringToSign, isSnsUrl, verifyWithCertificate } from "../src/lib/mail/sns.ts";
import { suppressionsFromEvent } from "../src/lib/mail/events.ts";
import { SuppressingProvider, SuppressedError, normalizeEmail } from "../src/lib/mail/suppression.ts";
import { mailMode, getMailProvider, hasRealMailProvider } from "../src/lib/mail/provider.ts";
import { replyAddress, parseReplyAddress } from "../src/lib/messaging/reply-address.ts";
import { relayEmail } from "../src/lib/messaging/relay.ts";
import { parseInbound } from "../src/lib/messaging/inbound-mime.ts";

process.env.MESSAGE_TOKEN_SECRET = "test-secret-0123456789";

test("addresses default to the site's own domain and can be overridden", () => {
  for (const k of ["MAIL_FROM_HELLO", "MAIL_FROM_NOREPLY", "STAFF_MAIL_TO", "MESSAGE_REPLY_DOMAIN"]) delete process.env[k];
  assert.deepEqual(mailAddresses(), { hello: "hello@notnew.com", noreply: "noreply@notnew.com", staff: "staff@notnew.com", support: "support@notnew.com", replyDomain: undefined });
  process.env.STAFF_MAIL_TO = "me@example.com";
  assert.equal(mailAddresses().staff, "me@example.com");
  delete process.env.STAFF_MAIL_TO;
});

test("real mail is off unless MAIL_PROVIDER=ses", () => {
  delete process.env.MAIL_PROVIDER;
  assert.equal(mailMode(), "preview");
  assert.equal(hasRealMailProvider(), false);
  for (const v of ["", "SES", "true", "1", "smtp"]) {
    process.env.MAIL_PROVIDER = v;
    assert.equal(mailMode(), "preview", v);
  }
  process.env.MAIL_PROVIDER = "ses";
  assert.equal(mailMode(), "ses");
  assert.equal(getMailProvider().name, "ses");
  delete process.env.MAIL_PROVIDER;
});

test("the SES request: named sender, reply-to, configuration set, one-click unsubscribe headers", () => {
  const c = buildSendCommand(
    { to: "a@example.com", from: "hello@notnew.com", replyTo: "support@notnew.com", subject: "S", text: "t", html: "<p>h</p>", headers: { "List-Unsubscribe": "<https://notnew.com/alerts/off?t=x>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } },
    "notnew-events",
  ).input;
  assert.equal(c.FromEmailAddress, '"NotNew" <hello@notnew.com>');
  assert.deepEqual(c.Destination.ToAddresses, ["a@example.com"]);
  assert.deepEqual(c.ReplyToAddresses, ["support@notnew.com"]);
  assert.equal(c.ConfigurationSetName, "notnew-events");
  assert.deepEqual(c.Content.Simple.Headers.map((h) => h.Name), ["List-Unsubscribe", "List-Unsubscribe-Post"]);
  assert.equal(c.Content.Simple.Body.Html.Data, "<p>h</p>");
  const plain = buildSendCommand({ to: "a@example.com", from: "noreply@notnew.com", subject: "S", text: "t", html: "" }).input;
  assert.equal(plain.Content.Simple.Body.Html, undefined);
  assert.equal(plain.Content.Simple.Headers, undefined);
  assert.equal(formatFrom("x@y.com", null), "x@y.com");
  assert.equal(formatFrom("x@y.com", 'Bad"Name'), '"BadName" <x@y.com>');
});

test("SNS: the signed text, and only SNS addresses are trusted", () => {
  const n = { Type: "Notification", MessageId: "m1", TopicArn: "arn:t", Message: "hi", Timestamp: "2027-01-01T00:00:00Z" };
  assert.equal(stringToSign(n), "Message\nhi\nMessageId\nm1\nTimestamp\n2027-01-01T00:00:00Z\nTopicArn\narn:t\nType\nNotification\n");
  assert.ok(stringToSign({ ...n, Subject: "s" }).includes("Subject\ns\n"));
  const c = { Type: "SubscriptionConfirmation", MessageId: "m", TopicArn: "arn:t", Message: "x", Timestamp: "t", Token: "tok", SubscribeURL: "https://sns.us-west-2.amazonaws.com/?a=1" };
  assert.ok(stringToSign(c).indexOf("SubscribeURL") < stringToSign(c).indexOf("Token"));
  assert.ok(isSnsUrl("https://sns.us-west-2.amazonaws.com/SimpleNotificationService-abc.pem"));
  for (const bad of ["http://sns.us-west-2.amazonaws.com/x.pem", "https://sns.us-west-2.amazonaws.com.evil.com/x.pem", "https://evil.com/sns.us-west-2.amazonaws.com", "https://user@sns.us-west-2.amazonaws.com/x", "not a url", "https://amazonaws.com/x"])
    assert.equal(isSnsUrl(bad), false, bad);
});

test("SNS: a real signature verifies, a changed message or a wrong key does not", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey;
  const pem = (k) => k.export({ type: "spki", format: "pem" });
  for (const [version, algo] of [["1", "RSA-SHA1"], ["2", "RSA-SHA256"]]) {
    const m = { Type: "Notification", MessageId: "m1", TopicArn: "arn:t", Message: '{"eventType":"Bounce"}', Timestamp: "2027-01-01T00:00:00Z", SignatureVersion: version };
    m.Signature = createSign(algo).update(stringToSign(m)).sign(privateKey, "base64");
    assert.equal(verifyWithCertificate(m, pem(publicKey)), true, version);
    assert.equal(verifyWithCertificate({ ...m, Message: '{"eventType":"Complaint"}' }, pem(publicKey)), false);
    assert.equal(verifyWithCertificate(m, pem(other)), false);
  }
  assert.equal(verifyWithCertificate({ Type: "Notification", SignatureVersion: "9", Signature: "x" }, pem(publicKey)), false);
  assert.equal(verifyWithCertificate({ Type: "Notification", SignatureVersion: "1" }, pem(publicKey)), false);
});

test("bounce and complaint events: only permanent bounces and complaints suppress", () => {
  const bounce = (type, addr = "Gone@Example.com") => JSON.stringify({ eventType: "Bounce", bounce: { bounceType: type, bounceSubType: "General", bouncedRecipients: [{ emailAddress: addr }] } });
  assert.deepEqual(suppressionsFromEvent(bounce("Permanent")), [{ email: "Gone@Example.com", reason: "BOUNCE", detail: "permanent bounce: General" }]);
  assert.deepEqual(suppressionsFromEvent(bounce("Transient")), []);
  assert.deepEqual(suppressionsFromEvent(bounce("Undetermined")), []);
  const complaint = JSON.stringify({ notificationType: "Complaint", complaint: { complaintFeedbackType: "abuse", complainedRecipients: [{ emailAddress: "a@x.com" }, { emailAddress: "b@x.com" }] } });
  assert.deepEqual(suppressionsFromEvent(complaint).map((a) => [a.email, a.reason]), [["a@x.com", "COMPLAINT"], ["b@x.com", "COMPLAINT"]]);
  assert.deepEqual(suppressionsFromEvent(JSON.stringify({ eventType: "Delivery" })), []);
  assert.deepEqual(suppressionsFromEvent("not json"), []);
  assert.equal(normalizeEmail("  A@B.com "), "a@b.com");
});

test("a suppressed address never reaches the provider", async () => {
  const sent = [];
  const inner = { name: "ses", send: async (m) => (sent.push(m), { id: "1" }) };
  const p = new SuppressingProvider(inner, async (e) => e === "bad@example.com");
  assert.deepEqual(await p.send({ to: "ok@example.com", from: "hello@notnew.com", subject: "s", text: "t", html: "" }), { id: "1" });
  await assert.rejects(() => p.send({ to: "bad@example.com", from: "hello@notnew.com", subject: "s", text: "t", html: "" }), SuppressedError);
  assert.equal(sent.length, 1);
  const base = { siteName: "NotNew", conversationId: "c1", recipient: { id: "u1", email: "bad@example.com", emailMessages: true }, senderName: "b", listingTitle: "T", threadUrl: "https://n/t", settingsUrl: "https://n/a", unsubscribeUrl: "https://n/u", body: "hi", replyByEmail: false };
  assert.deepEqual(await relayEmail(base, p), { status: "suppressed" });
});

test("reply domain: r-<token>@reply.notnew.com round-trips and rejects changes", () => {
  process.env.MESSAGE_REPLY_DOMAIN = "reply.notnew.com";
  const a = replyAddress("ckconv1abc", "ckuser9xyz");
  assert.match(a, /^r-ckconv1abc-ckuser9xyz-[0-9a-f]{12}@reply\.notnew\.com$/);
  assert.deepEqual(parseReplyAddress(`Chris <${a}>`), { conversationId: "ckconv1abc", recipientId: "ckuser9xyz" });
  assert.equal(parseReplyAddress(a.replace("ckuser9xyz", "ckuserOTHER")), null);
  assert.equal(parseReplyAddress(a.replace("r-", "x-")), null);
  assert.equal(parseReplyAddress(a.replace("reply.notnew.com", "notnew.com")), null);
  delete process.env.MESSAGE_REPLY_DOMAIN;
});

const eml = (h, body = "Sounds good, $400.\n\nOn Tue, Jan 1, 2027 at 9:01 AM NotNew <r-x@reply.notnew.com> wrote:\n> hi") =>
  Buffer.from(`${Object.entries({ From: "Seller <seller@example.com>", To: "r-x@reply.notnew.com", Subject: "Re: a thing", "Message-ID": "<1@example.com>", ...h }).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${body}\r\n`);
const pass = { "X-SES-Spam-Verdict": "PASS", "X-SES-Virus-Verdict": "PASS", "X-SES-DKIM-Verdict": "PASS", "X-SES-SPF-Verdict": "PASS" };

test("received mail: only scanned and authenticated messages are read", async () => {
  const ok = await parseInbound(eml(pass), "reply/abc");
  assert.equal(ok.mail.from, "seller@example.com");
  assert.deepEqual(ok.mail.to, ["r-x@reply.notnew.com"]);
  assert.equal(ok.mail.messageId, "reply/abc");
  assert.match(ok.mail.text, /^Sounds good/);
  assert.match((await parseInbound(eml({ ...pass, "X-SES-Spam-Verdict": "FAIL" }), "k")).rejected, /spam/);
  assert.match((await parseInbound(eml({ ...pass, "X-SES-Virus-Verdict": "FAIL" }), "k")).rejected, /virus/);
  assert.match((await parseInbound(eml({ ...pass, "X-SES-DKIM-Verdict": "FAIL", "X-SES-SPF-Verdict": "FAIL" }), "k")).rejected, /authenticated/);
  assert.equal((await parseInbound(eml({ ...pass, "X-SES-DKIM-Verdict": "FAIL" }), "k")).mail.from, "seller@example.com");
  assert.match((await parseInbound(eml({}), "k")).rejected, /spam/);
});

test("mail credentials: own variable pair only, else the default chain", () => {
  for (const k of ["MAIL_AWS_ACCESS_KEY_ID", "MAIL_AWS_SECRET_ACCESS_KEY"]) delete process.env[k];
  assert.equal(mailCredentials(), undefined);
  process.env.MAIL_AWS_ACCESS_KEY_ID = "AKIAEXAMPLE";
  assert.equal(mailCredentials(), undefined);
  process.env.MAIL_AWS_SECRET_ACCESS_KEY = " s3cret ";
  assert.deepEqual(mailCredentials(), { accessKeyId: "AKIAEXAMPLE", secretAccessKey: "s3cret" });
  process.env.AWS_ACCESS_KEY_ID = "OTHER";
  assert.equal(mailCredentials().accessKeyId, "AKIAEXAMPLE");
  for (const k of ["MAIL_AWS_ACCESS_KEY_ID", "MAIL_AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID"]) delete process.env[k];
});
