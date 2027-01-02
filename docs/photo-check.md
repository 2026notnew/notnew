# Nightly photo check

Why: `hasPhoto` only proves a find's photo URL *looks* like a web address. On 2026-12-30 an audit of all 46,123 approved-find photo URLs found 72 that really fail, every one a photo still hotlinked from the seller's site (our own CloudFront copies: 0 of 45,491 failed). A shop removes or renames a photo, and the find shows a placeholder (PR 120/123) but stays in listings and the sitemap.

What: `scripts/check-photos.ts`, a plain Node script (no AI, no cost). SEO: an unpublished find leaves the sitemap and its page 404s, the same as every other takedown.

## Rules
- **Which finds:** approved, `hasPhoto`, `images[]` empty (still hotlinked), about 630. `--all` checks every approved find (use weekly).
- **One photo:** ranged GET (first 1 KB), browser User-Agent, the site as Referer, 10 s timeout, one request a second per host. Fail = 404/410, an HTML or `{}` body, anything that is not a picture by its first bytes, or under 1 KB (1x1 placeholders). Blocked = 401/403 (shops that refuse servers but load fine in a browser; never counted). Inconclusive = timeout, reset, 429, 5xx. The file's first bytes win over its Content-Type.
- **One find:** bad only when none of its photos loads.
- **Over nights** (state in `PHOTO_CHECK_STATE`, default `~/notnew-server/state/photo-check.json`): 2 failing nights in a row unpublish. A doubtful night waits, and 3 doubtful nights in a row count as one failure. A good night clears the find. Running twice on one night counts once.
- **Unpublish:** status PENDING, featured cleared, a `ModerationLog` row (actor `photo-check`, action `unpublish`, bulkId `photo-check-YYYY-MM-DD`), and an undo file `PHOTO_CHECK_OUT/photo-check-DATE.undo.json`.
- **Mail:** only when something changed tonight (a find unpublished, or a photo that started failing) to `PHOTO_CHECK_MAIL_TO` (default `staff@notnew.com`). Sent with SES when `MAIL_PROVIDER=ses` (refuses the althewops identity), otherwise written to `PHOTO_CHECK_OUT/email-preview-DATE.txt`, as the data checks do.

## Run it
    tsx scripts/check-photos.ts              # dry run (default): prints, writes nothing
    tsx scripts/check-photos.ts --apply      # counts the night, unpublishes, mails on change
    tsx scripts/check-photos.ts --undo ~/notnew-server/logs/photo-check/photo-check-DATE.undo.json
    npm run test:photo-check

## Install on Minimalist (after Chris says deploy)
1. Run the dry run by hand and read the list. The 5 finds with connection errors from the 12-30 audit should show as WATCH, not UNPUBLISH.
2. `sed "s#/Users/chrismenke#$HOME#g" deploy/photo-check/com.notnew.photo-check.plist > ~/Library/LaunchAgents/com.notnew.photo-check.plist`
3. `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.notnew.photo-check.plist`; test with `launchctl kickstart gui/$(id -u)/com.notnew.photo-check`; log is `~/notnew-server/logs/photo-check.log`. The plist runs `--apply` at 04:15.

## On AWS later
No launchd-specific code: it needs only `DATABASE_URL`, `SITE_URL` and writable `PHOTO_CHECK_STATE` / `PHOTO_CHECK_OUT` paths (or move the state into a table). Run `tsx scripts/check-photos.ts --apply` from a scheduled job (EventBridge + ECS/Lightsail cron). The state file must survive between nights.

## Source fix (not in this change)
Copy hotlinked photos to our CloudFront at import, as is done for 99% of finds (the Shopify shops skipped this). Then the check has nothing left to watch.
