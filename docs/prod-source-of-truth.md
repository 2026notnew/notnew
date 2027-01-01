# Live site as the source of truth

Today Minimalist holds the master database, moderation happens there, and `deploy/catalog-sync/` pushes it to the live server (AWS Lightsail, notnew.com) every night. This plan flips that: **the live database is the master, moderation moves to the live site, and Minimalist becomes the crawler and the test bench.** Nothing in this PR changes a running system; every piece is a script that stays off until Chris approves the cutover.

## Why crawlers stay on Minimalist
Several sources (eBay, Cloudflare-fronted dealers) refuse datacenter addresses like AWS's but accept Minimalist's home connection. So finding and fetching stays there; only the results travel.

## Flow after the cutover
```
Minimalist (finder)  --finds-*.json-->  s3://notnew-inbox-…/prod-inbox/   (private, SSE)
                                              |
live server, hourly: live-import.sh  -->  import-finds.ts  -->  QueueItem (QUEUED, never published)
                                              |
                              moderator approves in /admin/queue on notnew.com
Minimalist dev DB  <--nightly, scrubbed--  pg_dump of the live DB
```

| Piece | File | Runs on |
|---|---|---|
| Upload finder output | `deploy/prod/push-finds.sh` / `.mjs` | Minimalist |
| Pull, de-dupe, queue as PENDING | `deploy/prod/live-import.sh` (uses the existing `scripts/import-finds.ts`: shop rules, moderation rules, URL de-dupe, rejects log) | live server |
| Prod to dev copy | `deploy/prod/refresh-dev-from-prod.sh` + `scrub-dev.sql` | Minimalist |
| Stop the old push | `deploy/prod/retire-catalog-sync.sh` | Minimalist |
| The old push (kept for history) | `deploy/catalog-sync/` | Minimalist |

The importer is the same code Minimalist runs today, so a crawler bug cannot publish anything: items land QUEUED and wait for a moderator.

## Dev copy scrubbing
`scrub-dev.sql` runs only on the restored copy and replaces member emails (`user-<id>@example.invalid`), private message bodies, feedback text and notes, flag notes, and the alert/message tokens. It then prints four counts that must all be 0; the refresh script refuses to swap the new database in otherwise. The dump is restored into `notnew_refresh` first and the running dev DB is renamed (last 3 kept as `notnew_prev_<date>`), so it is reversible. Tested on a restore of the 12/31 backup: all counts 0.

Not scrubbed, on purpose: public content (finds, comments, votes, usernames). Clerk ids stay, but dev uses different Clerk keys, so they cannot sign in.

## SEO
- **Crawlable only at the end.** The site is still behind the password gate and `noindex, nofollow`; this PR does not lift it. Lifting it stays the step in `docs/seo.md` ("Before lifting the gate").
- **URLs and ids do not change.** Find addresses end in the find id. The nightly push overwrote the whole catalog, including re-approved duplicates (1,290 deleted on the first push); after the cutover nothing deletes or re-ids a published find, which is better for indexed URLs.
- **Moderation is the indexing gate.** Only approved finds with a photo appear in the sitemap; QUEUED items never do.
- **Duplicates:** the importer's URL de-dupe runs against the live DB, which prevents thin duplicate pages. Keep that check on the live side.
- **Descriptions:** `--no-describe` keeps the model call out of the import job. Finds without a write-up have a weak meta description, so the write-up step should run before approval (see open item 3).
- **Canonical host:** `NEXT_PUBLIC_SITE_URL=https://notnew.com` is already set on the server; `www` 301s to the bare host.

## Open items for Chris
1. **Cutover moment.** Until then keep moderating on Minimalist and keep the nightly push; moderating in both places would trip the push's gates (that is what they are for).
2. **AWS permissions (proposals, not created).** Minimalist writer: `s3:PutObject`, `s3:GetObject` (size check) on `prod-inbox/*`. Live server reader: `s3:ListBucket` (prefix `prod-inbox/`) and `s3:GetObject`. The server holds no AWS keys today, so it needs an IAM user or role; an account change that waits for a yes.
3. **Descriptions.** Write on Minimalist before upload (existing key, but before de-dupe) or on the live server (key needed there)?
4. **Member submissions** exist only on the live DB and reach Minimalist through the nightly refresh. No reverse sync.
5. **Photos.** The importer keeps the source image URL as today; copying into the media bucket is a separate decision.

## Cutover checklist
1. Run the last nightly push by hand; confirm the gates pass and counts match.
2. `deploy/prod/retire-catalog-sync.sh` on Minimalist.
3. Create the two IAM pieces, add `env/prod-inbox.env` on Minimalist, install `live-import.sh` hourly on the server.
4. `push-finds.sh --dry-run`, upload one small batch, confirm it arrives QUEUED on notnew.com.
5. Moderate on notnew.com from then on.

**Undo:** restore the `com.notnew.catalog-sync.plist.retired-*` file and bootstrap it; remove the server cron entry. The dev DB rolls back via the `notnew_prev_<date>` rename.
