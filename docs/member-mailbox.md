# Member mailbox

In-site messaging between a buyer and a member who listed an item. Gated by `MEMBER_LISTINGS_ENABLED`.

- **Contact seller** (`ContactSeller`) shows on an available listing for signed-in non-owners. It starts a `Conversation` per listing and buyer.
- **Pages**: `/account/messages` (inbox, unread first) and `/account/messages/[id]` (thread, reply, block, report). The header shows a Messages link with an unread badge.
- **Actions** (`src/lib/message-actions.ts`): `sendMessage`, `blockConversation`, `unblockConversation`, `reportConversation` (files a SCAM flag and closes the thread), `saveMessageEmail`, `releaseMessage`, `deleteHeldMessage`.
- **Guards**: messages that trip `config/message-rules.json` are held. Staff review them at `/admin/messages`; held messages are never relayed.
- **Email relay**: after a message is saved, `relayMessage` runs via `after()` through the `MailProvider` interface. No provider is wired yet, so nothing is sent. Mail always comes from `2026notnew@gmail.com`. Members opt in under Account (`saveMessageEmail`).
- **Unsubscribe**: `/messages/off?...` (GET and POST), signed with `messageToken`, open past the site gate.
- **Not built**: the inbox poller for reply-by-email. It waits on the provider choice.
- **SEO**: all mailbox pages are signed-in and not indexed.
