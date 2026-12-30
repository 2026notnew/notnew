# Member-listed items

Members list their own items for sale next to finds. Full scope: the "Scope: member-listed items" doc in the NotNew project. This file records what is built and the rules the code relies on.

## Rules (Chris, 2026-12-30)

- One kind of row: `Find.kind` is `FIND` (shares someone else's listing, links out) or `LISTING` (a member's own item). Same table, same URLs, same search.
- A listing has `url = null` and `sourceSite = MEMBER` (label "Listed by a member"). A database check (`Find_url_by_kind`) enforces that a find always has a link and a listing never does.
- Price required in the form (code, not the column); no minimum for listings. The $100 floor stays for finds.
- Photos: 1 to 10, `images[0]` is the cover. Contact is by in-site mailbox with relayed email; no payments on the site.
- Every listing goes through the approval queue and the moderation rules. A new seller's first listing gets one review. Vehicles are allowed; firearms and weapons are blocked.
- No expiry; a mark-as-sold button sets `availability = SOLD` and `soldAt`.
- Minimalist is dev only; AWS is production (read/write). Nothing here deploys anywhere.

## Feature flag

`MEMBER_LISTINGS_ENABLED=1` turns member listings on. Off (the default), `publicKinds()` (`src/lib/member-listings.ts`) adds `kind: FIND` to every public query: category and search lists (`listable`), the featured row, the find page, both sitemaps, the alert digest and price bands. Staff can still open a listing to preview it.

## What not to run on a listing

Anything that reads `Find.url` to talk to a source site must skip listings: the listing sweep, check-on-view, `/go/<id>`, price refresh, the stale audit. `sourceSite = MEMBER` is in `UNCHECKED_SOURCES`, `isCheckable` is false for a null url, and `/go` redirects to the find page. New crawlers should select with `linked()` or `kind: "FIND"`.

## SEO

Listings use the find address pattern (`/finds/<top category>/<title>-<id>`, `docs/seo.md`), the same canonical, sitemap entry (approved, with photo, available), `Product` JSON-LD and breadcrumbs. Sold listings stay up as a record and leave the sitemap. Nothing unapproved is served. Still to do in later PRs: offer `seller` as a member display name, delivery in the markup, descriptions as plain text with no links.

## Built so far

1. Data model and gate (this PR): `FindKind`, `Delivery`, `SourceSite.MEMBER`, nullable `url`, `bestOffer`, `delivery`, `soldAt`, the flag, the crawler exclusions, tests.
2. Submit form and photos: `/submit` shows a "What would you like to do?" dropdown (share a find, or list my own item) once listings are open (flag on, or staff). The listing form takes 1 to 10 photos (first is the cover; drag or arrows to reorder; shrunk to 2048 px and re-saved in the browser, which removes EXIF location), title, description, category, condition, price (required, any amount, optional "or best offer"), town and region (a street address is refused), pickup/shipping/both, and an "I own this" box. `submitListing` (`src/lib/listing-actions.ts`) checks the account (active, and a public username that is not the start of the email address), applies the same spam rules, rate limit and `config/moderation-rules.json` as finds (a block rule such as firearms refuses; a review rule holds it), and saves a Pending listing for the queue. Photo uploads for listings are signed for an exact size of 10 MB at most. `/submit?type=listing` opens the listing form directly.
3. Display and SEO: a listing's find page shows all its photos in a gallery (cover first, every photo in the markup with "photo n of N" alt text), "or best offer", the delivery option, "Listed by a member: <username>", and a seller-marked-sold banner. Cards and rows carry a "Listed by a member" badge. `Product` JSON-LD names the member's username as a `Person` seller and lists up to 10 photos; the meta description is the write-up plus "For sale in <town, region>." The page does not ask a source site whether the item is still there. Search, categories, the sitemap and alert digests include listings automatically once the flag is on (they share the find address pattern). Contact-the-seller arrives with the mailbox.
4. My listings (`/account/listings`, not indexed): a member sees each of their listings with a state (In review, Live, Sold, Taken down, Not approved) and can edit, mark sold, take down, or put back on sale. Mark sold sets `availability = SOLD` and `soldAt`; the page stays up as "Too late" and leaves the sitemap. Edits: price, best offer, condition, place and delivery apply at once; a changed title, description, category or photo set sends an approved listing back to Pending (the moderation rules and spam checks run again), so approved text and photos can't be swapped afterward. Every edit keeps a `FindRevision` snapshot. A member can only touch their own listings; staff use the admin pages.
