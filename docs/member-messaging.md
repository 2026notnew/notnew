# Member messaging and relayed email (foundation)

Buyers contact sellers of member listings through an in-site mailbox, and each message is also emailed. This is the groundwork only: tables, addressing, guards and email wording. There is no mailbox page, no send action and no mail provider yet.

## Decisions (Chris, 2026-12-30)

- Do the foundation for reply-by-email now.
- The mail provider (Gmail SMTP or SES) is not chosen. The relay is built behind `MailProvider` (`src/lib/messaging/mail.ts`) and nothing real is wired; with none set, mail is written to `~/notnew-server/logs/messages/` for reading, as the new-finds digest does.
- Mail is from `hello@notnew.com` (`MESSAGES_FROM` overrides). `assertSender` refuses any althewops or Adami address.
- No payments on the site; payment apps are not blocked in messages.

## Tables

`Conversation` (one per buyer per listing, `blockedById` when someone blocks the other) and `Message` (`via` SITE or EMAIL, `heldReason` when a guard hit, `emailedAt` / `emailStatus`). `UserPreference.emailMessages` and `messageToken` (for the unsubscribe link) mirror the alert-digest settings. Deleting a listing deletes its conversations.

## Reply by email

Every relayed email has Reply-To `r-<conversationId>-<recipientId>-<mac>@reply.notnew.com` (with `MESSAGE_REPLY_DOMAIN` set; otherwise the older `hello+<token>@notnew.com` form). SES stores mail for that domain in S3 and `scripts/poll-replies.ts` matches each reply to its thread. The token is an HMAC over conversation and recipient with `MESSAGE_TOKEN_SECRET`; `parseReplyAddress` rejects anything altered. When matching, the later poller must also check that the reply's From address is the recipient's account address, then pass the text through `stripQuotedReply`. Nobody's real address is shown to the other person.

Until a poller exists, emails are built with `replyByEmail: false`: Reply-To is the plain mailbox and the email points at the site.

## Guards

`config/message-rules.json`: links and scam-style phrases (gift cards, wire, crypto, "my shipping agent", overpayment, asking to move to WhatsApp or Telegram, verification codes) hold a message for staff instead of delivering it; empty or over 2000 characters is refused; 10 new threads a day and 30 messages an hour per member. Scams run through messages, not listings, so this is where abuse control lives.

## Needed to switch it on (later PRs)

`MESSAGE_TOKEN_SECRET` (and `MESSAGES_FROM` only if the identity ever changes); a provider chosen by Chris; the mailbox pages and send action; an inbox poller; staff view of held messages. All of it runs only on AWS prod; Minimalist stays on the preview provider.
