# How updates reach the live database after the cutover

New finds travel as files (Minimalist uploads `finds-*.json`, the live server imports them as PENDING). That covers **new** finds only. Everything that changes **existing** rows used to reach the live site through the nightly catalog push, which is now retired. This page lists what is affected and proposes how each one reaches live. Pick an option per row; the recommendation is marked.

`deploy/prod/with-live-db.sh` (this PR) is the tool behind option A: it runs one command on Minimalist with `DATABASE_URL` pointing at the live DB through an SSH tunnel, after a backup on the live server. Without `--live` it only prints what it would do.

## The options
- **A. Run on Minimalist against live (through the tunnel).** The script keeps Minimalist's IP for dealer fetches and writes straight to the live rows. Needs the laptop-side machine up at the time; a failure is visible in the log and retried the next night. Backup per run; dry run first.
- **B. Run on the live server (cron).** No tunnel, always on. Only for jobs that do not need Minimalist's IP.
- **C. Ship the change as a file, like finds.** A new "updates" file type (sold, price) uploaded to S3 and applied by the live server. Most robust, but new code and a new importer; only worth it if A proves flaky.
- **D. Leave it on Minimalist's dev DB only.** Right for things that are only for development.

## What needs a home

| Job | Where it runs today | Proposed | Why |
|---|---|---|---|
| Sold / ended sweep (`ingest.ts --check-only`, the "too late" pass) | Minimalist, local DB, 01:11 | **A**, nightly, after the night run, with `--live` | Needs dealer fetches from Minimalist's address; the result (marking finds Too Late) must change live rows. |
| Photo check (`check-photos.ts`) | Minimalist, local DB | **A**, same window | Same reason. |
| Price changes on listed finds (inside `feed-shops.ts`: `recordPrices`) | Minimalist, local DB, 01:30 | **A** for the price step; the feed file step keeps uploading new finds (PR A) | Price history has to land on live finds; the feed run reads shop feeds from Minimalist's address. |
| FX rates (`refresh-fx.ts`) | Minimalist, local DB | **B**, daily cron on the live server | Plain HTTP to a rates API, no IP issue; live prices use live rates. |
| Category tree and structure scripts (`category-nodes`, `fold-children`, `move-items`, `refile-themed`, `theme-children`, `watch-brands`, ...) | Minimalist, local DB, run by hand | **A**, run by hand: dry run, review, then `--live` | These are deliberate catalog edits; the live DB is now where they must land. Always back up (the wrapper does). |
| Backfills and fixes (`backfill-*`, `fix-*`, `strip-invented`, `guess-conditions`) | Minimalist, local DB, by hand | **A**, by hand as above | Same. |
| Model chips (`models.ts --assign`) and places (`backfill-places.ts`) in the night run | Minimalist, local DB | **A**, nightly | Derived data on live finds. |
| Alert digests (`send-digests.ts`) | Minimalist, local users | **B**, on the live server, once SES and `ALERTS_FROM` exist | Members live on the live DB; preview-only today. |
| Description writing | live server (done) | done | PR 131. |
| Dev refresh | Minimalist | D | Dev copy only. |

## Recommended setup
1. Keep new finds on the file route (PR A for feeds and the night run).
2. Add **one nightly job on Minimalist** after the night run (about 02:30) that runs the sweeps and derived-data steps through `with-live-db.sh --live`: sold/ended sweep, photo check, model chips, places, price step. One backup, one tunnel, several commands (a small runner script; a follow-up PR once this wrapper is reviewed).
3. Run FX on the live server by cron (B), one line and a pinned tsx.
4. Category and backfill scripts stay manual: dry run, read the output, then `--live`.

## Safety
- Every `--live` run takes a backup first and keeps the last 7 on the live server (mode 600).
- The tunnel exists only while the command runs and only on 127.0.0.1.
- Secrets are read from files; nothing is printed.
- The dev refresh at 04:30 replaces the dev DB afterwards, so anything done only against dev is lost by design.

## Open points
- Running a long sweep against live while members use the site: the sweeps are row-by-row updates and should be safe, but the first live run should be watched.
- If the sweep cost on Minimalist's address is a problem, option C (ship updates as files) is the fallback.

## Update (sold check on click; live sweep)
- **Click-through (`/go/<id>`):** no visitor waits for a check on a fresh find. Checked in the last 6 hours: redirect at once, background check after. Older: ask the source first, at most 1 s (`LISTING_CLICK_WAIT_MS`); sold means the visitor lands on the find page with the Too Late banner; slow, blocked or failed means redirected anyway. Bots and prefetches never wait or trigger a check.
- **Find page:** always renders at once. `<LiveStatus>` (client) then calls `POST /api/finds/<id>/check` in the background (skipped when checked within 15 min); if the source says gone, the page refreshes with the Too Late banner. Bots trigger nothing.
- **Sweep order:** finds viewed or clicked in the last 14 days (`Find.lastViewedAt`, migration `20270102010000_find_last_viewed`) go first.
- **Sold / ended sweep runs from Minimalist against the live DB** (Chris's decision: shops block the AWS address more than the home one). `deploy/prod/minimalist-live-sweep.sh` calls `with-live-db.sh --live` (backup, tunnel) around `ingest.ts --check-only`; launchd job `deploy/prod/com.notnew.live-sweep.plist` at 02:15 PT, clear of the 01:00-02:00 night processes, cap 5,000 a night (`LISTING_SWEEP_MAX`), cut off after 135 minutes so it ends before the 04:15 photo check and 04:30 dev refresh. Unload the old local 01:11 sweep first so only one writes live. `deploy/prod/live-sweep.sh` + `notnew-live-sweep.cron` (on the live server) stay as an optional fallback; never schedule both. Click and view checks still run on the live server itself, from the AWS address.
- Other Minimalist jobs that change existing rows need the same parallel: photo check, price step, model chips, places, FX.
- SEO: a Too Late find keeps its URL and stays indexable; crawlers never trigger checks, so indexing is not slowed.
