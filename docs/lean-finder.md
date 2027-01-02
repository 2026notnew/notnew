# The lean finder

Finds a day's listings by reading good shops' own pages with a plain script. Rules decide what is kept.
Haiku (`claude-haiku-5-5`) is called once per chosen item, only for the short note and the category. It never browses or searches.

| What | Where |
| --- | --- |
| Shops and settings (edit this) | `config/lean-finder.json` |
| The run | `scripts/lean-finds.ts` |
| Rules | `src/lib/lean/rules.ts`, plus the site-wide `config/moderation-rules.json` |
| Reading pages | `src/lib/lean/page.ts` |
| The model call | `src/lib/lean/caption.ts` |
| Unattended run | `deploy/finder/lean-finds.sh`, `deploy/finder/com.notnew.lean-finds.plist` |
| Tests | `npm run test:lean-finds` |

## Running it

Dry run (writes `~/notnew-server/finder/lean/dry/`, sends nothing, prints the counts and the model cost):

    ~/notnew-server/app/deploy/finder/lean-finds.sh --dry-run

Real run: the same without `--dry-run`. It uploads to the live inbox with `push-finds.sh`; the hourly import on AWS queues the finds for a moderator. Nothing goes public by itself.

Logs: `~/notnew-server/logs/lean-finds.log`.

## Turning it on and off

Merging installs nothing. The install and remove commands are at the top of `deploy/finder/com.notnew.lean-finds.plist` (daily at 2:20 am). Turn off the Duet / Claude Code finds jobs at the same time, or both will run.

## The rules

- At least half the finds are from US sellers, checked last, after everything else is dropped.
- Up to 1,000 finds a day (`target`). At most 15 per shop per run, so the real number depends on how many shops answer. Shops are taken in turn, one item each, the ones read longest ago first. Reading stops once there are enough finds, so the other shops keep their stock for another day.
- Left out: under $100, sold or reserved, no price, no photo, copies (also when only the seller's text admits it), everyday goods, gun-like items, ivory, anything the moderation rules block (Nazi-era items, firearms and so on, in the title or the seller's text). Dated 1995 or later is left out unless signed, numbered, race-used, graded and the like, or the shop has `newerOk`.
- Not repeated: anything in the local database, the inbox repo, the inbox folders or this finder's earlier files.
- Categories must be a path shown on notnew.com/categories that day. If the model's answer isn't one, the shop's own `category` is used.
- At most 10 featured a day, counting the other finders' files for that day. The reason is a sentence from the seller's text, one per shop.
- A note with a number that isn't in the listing is thrown away.

The rules read words, not photos. A swastika visible only in a picture still needs the moderator.

## Adding a shop

Add an entry to `shops`, then try just that shop (no model calls):

    cd ~/notnew-server/app
    node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/lean-finds.ts --only example.com

| Field | Meaning |
| --- | --- |
| `name`, `host`, `country`, `category` | Required. `category` is an exact path from notnew.com/categories |
| `type` | `woo` (WooCommerce store feed), `shopify` (`/products.json`), `html` (a new-arrivals page), `sitemap`, `rss` |
| `currency` | For `shopify`, and pages that don't state one. Default USD |
| `listing`, `link` | `html`, `sitemap`: the page(s) to read and a pattern product addresses match |
| `card` | `html`, instead of `link`: a pattern for one item, with groups `url` and optionally `price` |
| `skipTitle`, `onlyTitle`, `skipLink`, `titleCut` | Patterns to leave out, keep only, or trim |
| `price`, `title`, `photo` | Patterns for pages without product markup; the first group is the value |
| `minPriceUsd`, `maxPerRun`, `newerOk` | Per-shop exceptions |
| `off` | A reason; the shop is skipped |

## Manners

It says who it is (`NotNewBot/1.0`), obeys robots.txt, waits 2 seconds between requests to a shop and honours Retry-After. If a shop refuses, it is left alone until the next run and listed as refused. It doesn't pretend to be a browser.

Shopify limits requests per visitor across all its shops. After 4 refusals in a row the remaining Shopify shops are skipped for the day; the daily order gives each a turn at the front.

## The API key

`ANTHROPIC_API_KEY` in `~/notnew-server/env/.env.local`. To set or replace it, in a terminal (the key stays hidden):

    ~/notnew-server/app/deploy/finder/set-anthropic-key.sh

A run stops calling the model at `maxModelUsdPerRun`; the rest get the shop's category and no note.
