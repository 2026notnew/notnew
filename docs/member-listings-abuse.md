# Abuse controls for member listings

Chris asked whether votes plus the approval queue are enough. They are not on their own: votes judge the item, not the seller, and scams show up in messages after approval. These are the extra gates (limits in `config/listing-rules.json` and `config/message-rules.json`).

1. **Report with auto-hide.** The flag form on a member listing offers "Looks like a scam" and "Not allowed here" (new `FlagReason` values SCAM and PROHIBITED) besides spam, sold and so on. When two different members report a live listing as scam, not allowed or spam, it goes back to Pending with a hold reason ("RPT: reported by 2 members (…)"), shows the amber badge in the queue, and is logged. Wrong-category, sold and other reports never hide a listing. Approving it again closes its open reports, so only fresh reports can pull it back. Finds are unchanged.
2. **New-seller limits.** Until a member has an approved listing that is at least 7 days old: 3 listings open at once (Pending, or Approved and for sale) and 5 submissions a day, on top of the 5 an hour and 20 a day everyone has. The first listing gets the normal single review.
3. **Message guards** (`src/lib/messaging/guard.ts`, already merged): links and scam phrases hold a message, 10 new threads a day and 30 messages an hour. Block and report on each thread arrive with the mailbox pages.
4. **Safety copy** on the submit form now, and on the listing and message pages with the mailbox.

Staff are exempt from the submit limits. Taking a listing down for good is a moderator's Reject.
