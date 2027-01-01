// Integration: needs a real, migrated Postgres. Run with TEST_DATABASE_URL pointing at a throwaway
// database (never the dev or live one); skipped otherwise.
//   TEST_DATABASE_URL=postgresql://localhost/notnew_mailtest npm run test:mail-db
import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL not set";
process.env.MESSAGE_TOKEN_SECRET = "test-secret-0123456789";
process.env.MESSAGE_REPLY_DOMAIN = "reply.notnew.com";

const { PrismaClient } = await import("@prisma/client");
const { PrismaPg } = await import("@prisma/adapter-pg");
const db = url ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) : null;
const { suppress, isSuppressed } = await import("../src/lib/mail/suppression.ts");
const { handleInboundReply } = await import("../src/lib/messaging/inbound-handler.ts");
const { replyAddress } = await import("../src/lib/messaging/reply-address.ts");

const tag = Date.now().toString(36);
let seller, buyer, conv;

test("setup", { skip }, async () => {
  await db.category.upsert({ where: { key: "CURIOSITIES" }, create: { key: "CURIOSITIES", slug: "curiosities", label: "Curiosities" }, update: {} });
  seller = await db.user.create({ data: { clerkId: `c-s-${tag}`, email: `Seller-${tag}@example.com`, username: `seller${tag}` } });
  buyer = await db.user.create({ data: { clerkId: `c-b-${tag}`, email: `buyer-${tag}@example.com`, username: `buyer${tag}` } });
  const find = await db.find.create({ data: { kind: "LISTING", title: "A lamp", description: "d", sourceSite: "OTHER", submittedBy: seller.id, status: "APPROVED" } });
  conv = await db.conversation.create({ data: { findId: find.id, buyerId: buyer.id, sellerId: seller.id } });
});

test("suppression: idempotent, and a complaint outranks a bounce", { skip }, async () => {
  const e = `Gone-${tag}@Example.com`;
  assert.equal(await isSuppressed(db, e), false);
  await suppress(db, e, "BOUNCE", "permanent bounce: General");
  await suppress(db, e.toLowerCase(), "BOUNCE", "again");
  assert.equal(await isSuppressed(db, e.toUpperCase()), true);
  assert.equal(await db.mailSuppression.count({ where: { email: e.toLowerCase() } }), 1);
  await suppress(db, e, "COMPLAINT", "complaint: abuse");
  assert.equal((await db.mailSuppression.findUnique({ where: { email: e.toLowerCase() } })).reason, "COMPLAINT");
  await suppress(db, e, "BOUNCE", "later bounce");
  assert.equal((await db.mailSuppression.findUnique({ where: { email: e.toLowerCase() } })).reason, "COMPLAINT");
});

const mail = (over = {}) => ({ messageId: `reply/${tag}-${Math.random()}`, from: `buyer-${tag}@example.com`, to: [replyAddress(conv.id, buyer.id)], text: "Yes, I'll take it.\n\nOn Tue, Jan 1, 2027 at 9:01 AM NotNew wrote:\n> hi", ...over });

test("inbound reply: posted as the member, quoted text removed, relayed once, not twice", { skip }, async () => {
  const relayed = [];
  const m = mail();
  const r = await handleInboundReply(db, m, async (id) => void relayed.push(id));
  assert.equal(r.status, "posted");
  const row = await db.message.findUnique({ where: { id: r.messageId } });
  assert.equal(row.body, "Yes, I'll take it.");
  assert.equal(row.via, "EMAIL");
  assert.equal(row.senderId, buyer.id);
  assert.equal(row.heldReason, null);
  assert.deepEqual(relayed, [r.messageId]);
  const again = await handleInboundReply(db, m, async (id) => void relayed.push(id));
  assert.deepEqual(again.messageId, r.messageId);
  assert.equal(relayed.length, 1);
  assert.equal(await db.message.count({ where: { conversationId: conv.id } }), 1);
});

test("inbound reply: wrong sender, forged address, closed thread, empty and linky replies", { skip }, async () => {
  const noRelay = async () => assert.fail("must not relay");
  assert.equal((await handleInboundReply(db, mail({ from: "someone@else.com" }), noRelay)).status, "rejected");
  assert.equal((await handleInboundReply(db, mail({ to: [replyAddress(conv.id, buyer.id).replace(conv.id, "nope")] }), noRelay)).status, "rejected");
  assert.equal((await handleInboundReply(db, mail({ to: ["hello@notnew.com"] }), noRelay)).status, "rejected");
  assert.equal((await handleInboundReply(db, mail({ text: "> only quoted\n" }), noRelay)).status, "rejected");
  const held = await handleInboundReply(db, mail({ text: "pay here https://evil.example/x" }), noRelay);
  assert.equal(held.status, "posted");
  assert.equal(held.held, true);
  assert.match((await db.message.findUnique({ where: { id: held.messageId } })).heldReason, /^M1/);
  await db.conversation.update({ where: { id: conv.id }, data: { blockedById: seller.id } });
  assert.equal((await handleInboundReply(db, mail(), noRelay)).status, "rejected");
  await db.conversation.update({ where: { id: conv.id }, data: { blockedById: null } });
  await db.user.update({ where: { id: buyer.id }, data: { status: "PAUSED" } });
  assert.equal((await handleInboundReply(db, mail(), noRelay)).status, "rejected");
  await db.user.update({ where: { id: buyer.id }, data: { status: "ACTIVE" } });
});

test("teardown", { skip }, async () => {
  await db.$disconnect();
});
