# Email

Everything here is **off by default**. With no settings changed the site writes each email to a file
instead of sending it (the "preview" provider), exactly as before. Real mail needs `MAIL_PROVIDER=ses`
plus the AWS resources listed at the bottom.

## What sends what

| Mail | From | To | Code |
|---|---|---|---|
| New-finds email (digests) | `hello@notnew.com` | members who opted in | `src/lib/alerts/send.ts`, `scripts/send-digests.ts` |
| Member messages (relay of a site message) | `hello@notnew.com`, Reply-To = reply address | the other member, if they left message emails on | `src/lib/messaging/relay*.ts` |
| Photo check, data checks | `noreply@notnew.com` | `staff@notnew.com` | `src/lib/mail/staff.ts` |

Addresses live in `src/lib/mail/addresses.ts`; each can be overridden (`MAIL_FROM_HELLO`, `MAIL_FROM_NOREPLY`,
`STAFF_MAIL_TO`, `MESSAGES_FROM`, `ALERTS_FROM`, `PHOTO_CHECK_MAIL_TO`). `assertSender` refuses any
althewops / Adami address. Support contact on the site is `support@notnew.com`.

## Settings (environment)

| Name | Meaning |
|---|---|
| `MAIL_PROVIDER` | `ses` sends; anything else (default) writes preview files |
| `AWS_REGION` | default `us-west-2` |
| `SES_CONFIGURATION_SET` | the set that routes bounce/complaint events to SNS |
| `SES_SNS_TOPIC_ARN` | the SNS topic allowed to post to `/api/ses-events`; unset = that endpoint answers 404 |
| `MESSAGE_REPLY_DOMAIN` | `reply.notnew.com`; unset = reply-by-email off |
| `MESSAGE_REPLY_BY_EMAIL` | `1` to put the reply address in relayed emails (needs the reply domain) |
| `MESSAGE_TOKEN_SECRET` | 16+ characters; signs reply addresses |
| `MAIL_INBOUND_BUCKET`, `MAIL_INBOUND_PREFIX` | where SES stores replies (`notnew-mail-152160818939`, `reply/`) for `scripts/poll-replies.ts` |

**Credentials:** Lightsail: `MAIL_AWS_ACCESS_KEY_ID` / `MAIL_AWS_SECRET_ACCESS_KEY` (the `notnew-mail` IAM user) in the service
environment. They are read only by the SES and reply-bucket clients (`src/lib/mail/aws.ts`), so the media client in `src/lib/s3.ts`
keeps the generic `AWS_*` chain and does not change identity. EC2: set neither and the instance role is used, with no code change.

## Sending and suppression

`MAIL_PROVIDER=ses` wraps the SES provider so a suppressed address is refused before SES is called
(`MailSuppression` table). Relay results are recorded on the message (`emailStatus`: sent, off, preview,
suppressed, failed); the new-finds script counts suppressed addresses and records nothing for them.

**Unsubscribe.** Every digest and relayed email carries a link and the `List-Unsubscribe` and
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers (RFC 8058). The link is a random per-member token
(`/alerts/off?t=…`, `/messages/off?t=…`): GET shows a button (mail scanners open links), POST turns the email off.
Both are open past the site password (`src/proxy.ts`).

**Bounces and complaints.** SES publishes events to SNS; SNS posts to `POST /api/ses-events`.
- The message signature is checked against the certificate SNS publishes (fetched only from an `sns.*.amazonaws.com`
  address), and the topic must equal `SES_SNS_TOPIC_ARN`. Anything else gets 403.
- A subscription confirmation is followed once, and only to an SNS address.
- A **permanent** bounce or a complaint adds the address to `MailSuppression`. A complaint also turns off that
  member's new-finds and message emails. Temporary bounces are ignored.
- To clear an address by hand: `delete from "MailSuppression" where email = '…';`

## Reply by email

Relayed emails use Reply-To `r-<token>@reply.notnew.com`. SES receives mail for `reply.notnew.com` and stores it in
S3 (`reply/`). `scripts/poll-replies.ts` (run from cron on the server that has the database) reads each stored email:
it must have passed SES's spam and virus scans and be authenticated (DKIM or SPF); the reply address must carry a valid
signature; the sender must be the member's own account address; the thread must be open. The text is cut at the quoted
reply, passes the same guard as a site message (links and scam phrases are held for staff), and is posted with `via = EMAIL`
and relayed to the other member. Posted and refused emails are deleted from the bucket; a failure keeps the email and
retries next run (`Message.inboundId` keeps one email from posting twice). `--dry` lists without posting or deleting.

## SEO

No indexable pages were added. `/api/` and `/messages` are disallowed in `robots.txt`; the unsubscribe pages and the
webhook are not linked anywhere.

## Switching on (checklist; nothing below is done by this PR)

1. **Mailboxes/aliases** in Google Workspace for `hello@`, `noreply@` (may bounce), `staff@`, `support@`, `dmarc@`.
2. **SES configuration set** (e.g. `notnew-events`) with an event destination publishing Bounce and Complaint to a new **SNS topic**;
   an **HTTPS subscription** of that topic to `https://notnew.com/api/ses-events`. Set `SES_SNS_TOPIC_ARN` and `SES_CONFIGURATION_SET`.
3. **IAM user** `notnew-mail` (or the EC2 instance role later): `ses:SendEmail` on identity `arn:aws:ses:us-west-2:152160818939:identity/notnew.com`;
   `s3:ListBucket` (prefix `reply/`), `s3:GetObject`, `s3:DeleteObject` on `notnew-mail-152160818939/reply/*`. Access key into the service env.
4. **SES production access** granted (sandbox sends only to verified addresses).
5. Run the migration (`prisma migrate deploy`), deploy, then set `MAIL_PROVIDER=ses` and restart. First send to your own address.
6. For reply-by-email: set `MESSAGE_REPLY_DOMAIN`, `MESSAGE_TOKEN_SECRET`, `MAIL_INBOUND_BUCKET`, `MESSAGE_REPLY_BY_EMAIL=1`; cron `poll-replies.ts` every few minutes.

## Tests

`npm run test:mail` (addresses, off-by-default, SES request, SNS signatures, event parsing, suppression, reply
addresses, received-mail checks). `TEST_DATABASE_URL=<throwaway migrated db> npm run test:mail-db` (suppression and the
reply handler against a real database; skipped otherwise). The SNS fetch, a real SES send and S3 reads are not covered; they
need the AWS resources above.
