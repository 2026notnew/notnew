# Auction end times

An auction find needs `endsAt` in its inbox JSON (that also records `listingFormat` AUCTION). For a Buy It Now item send `"format":"FIXED"`, so it is never mistaken for an auction. The importer refuses a lot that has already ended;
otherwise it stores the time on the queue item, Approve copies it to `Find.expiresAt`, and
`scripts/ingest.ts` marks the find Too Late (reason ENDED) once the time passes, with no network call.

## eBay, no API keys
eBay answers scripted requests from Minimalist with 403 (even curl-cffi), but a real browser page works.
An item page carries, in its inline JSON:

- `"auctionData":{"endAtOrAfter":"2026-12-30T05:31:23Z", ...}` for an auction, `"auctionData":null` for Buy It Now;
- `"endDate":{"value":"..."}` is on every listing, auction or not (a Buy It Now's is its renewal date): use it only when `auctionData` is not null.

In the browser pane, on an item page:

```js
const h = document.documentElement.outerHTML;
h.match(/"auctionData":\{"endAtOrAfter":"([^"]+)"/)?.[1] ?? null; // null = not an auction
```

Searches with `LH_Auction=1` list only auctions. Put the value in `endsAt` for each item.

## RockPosters.com
No end time in the page's HTML or `products.json` (the Webkul auction app fills "Bidding Ends" in after load, behind a short-lived token).
The shop's `/collections/live-auctions` list is the signal instead: see `isAuctionLot` in `src/lib/ingest/listing-status.ts`.
