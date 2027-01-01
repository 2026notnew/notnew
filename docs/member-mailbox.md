# Member mailbox

In-site messaging between a buyer and a member who listed an item. Gated by `MEMBER_LISTINGS_ENABLED`.

- **Contact seller** (`ContactSeller`) shows on an available listing for signed-in non-owners. It starts a `Conversation` per listing and buyer.
- **Pages**: `/account/messages` (inbox, unread first) and `/account/messages/[id]` (thread, reply, block, report). The header shows a Messages link with an unread badge.
- **Actions** (`src/lib/message-actions.ts`): `sendMessage`, `blockConversation`, `unblockConversation`, `reportConversation` (files a SCAM flag and closes the thread), `saveMessageEmail`, `releaseMessage`, `deleteHeldMessage`.
- **Guards**: messages that trip `config/message-rules.json` are held. Staff review them at `/admin/messages`; held messages are never relayed.
- **Email relay**: after a message is saved, `relayMessage` runs via `after()` through the `MailProvider` interface. With `MAIL_PROVIDER` unset nothing is sent (preview files); with `MAIL_PROVIDER=ses` it goes out from `hello@notnew.com` (see `docs/email.md`). Members opt in under Account (`saveMessageEmail`).
- **Unsubscribe**: `/messages/off?...` (GET and POST), signed with `messageToken`, open past the site gate.
- **Reply by email**: `scripts/poll-replies.ts` posts replies received at `reply.notnew.com` (off until the reply domain is set; see `docs/email.md`).
- **SEO**: all mailbox pages are signed-in and not indexed.
