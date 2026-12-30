# SEO

Standing consideration: every user-facing change should say what it does to how the site reads to a search engine (address, title, description, structured data, indexability). The site is still behind the shared password (`SITE_PASSWORD`, see `site-gate.md`), so none of this is indexed yet. The plan is to get it right first, then lift the gate.

## Find addresses

`/finds/<top-level category slug>/<title words>-<id>`, e.g. `/finds/watches-clocks/rolex-submariner-5513-cmy6y3z6600ng4iud65l9yztl`. Code: `src/lib/find-path.ts`.

- **The id at the end is the only thing that loads the find.** Retitling a find or moving it between categories never breaks a link: the page compares the address it was asked for with the current canonical one and permanently redirects (308) when they differ.
- **Top-level category only.** Category paths go four deep and the tree is still being reorganized; every deeper move would change the address of every find under it. Top-level slugs rarely move. The full path is in the breadcrumb markup and the page's own breadcrumb.
- **Why not the full category path:** longer, brittle, and the keywords in the deep levels are already in the title and the breadcrumb.
- A bare `/finds/<id>` redirects to the canonical address (alerts and moderation pages still use it).
- Titles are transliterated to ASCII (accents dropped), `&` becomes "and", and cut to 60 characters at a word. A title with nothing usable (all CJK, say) leaves just the id.
- A find in several categories (`FindCategory`) uses its primary `Find.category`.

## What each find page carries

- `<link rel="canonical">` to its address; Open Graph and Twitter tags with the cover photo.
- Meta description: the first ~155 characters of the write-up, cut at a word.
- JSON-LD `Product` (name, description, up to 4 photos, and an `Offer` with price, currency, condition, availability) and `BreadcrumbList` (site, each category level, the find).
- The offer is left out when there is no real price: missing, zero, or a price-on-application placeholder (shop feeds use seven-figure dummies).
- `noindex` when the find has no photo (a staff-only preview).

## Member listings

A member's own item uses the same address, canonical, breadcrumb and sitemap rules. Its `Product` markup names the member's public username as a `Person` seller and lists up to 10 photos; its meta description ends "For sale in <town, region>.". It is `noindex` only if it has no photo. Nothing is served until a moderator approves it, and none of it is public while `MEMBER_LISTINGS_ENABLED` is off. See `member-listings.md`.

## Sitemaps

`/sitemap.xml` is an index; `/sitemaps/0` is the home page, about and every category; `/sitemaps/1..n` are 10,000 finds each, ordered by id so a page of finds does not shift. Only approved finds with a photo that are still available are listed. Sold and ended finds stay up as a record (marked `SoldOut` in the markup) and drop out of the sitemap. `robots.txt` points at the index.

## Filter and utility pages

- Category pages already canonicalize to the plain category address and are `noindex, follow` with a `model`, `style`, `sort` or `page` query (`categories/resolve.ts`). Pagination is a crawl space we keep out on purpose; the sitemap lists every find, so deep items are still found.
- `/search`, `/go/`, `/admin`, `/account`, `/alerts`, `/enter` are disallowed in `robots.txt`; `/go/` also answers with `X-Robots-Tag: noindex`.

## Before lifting the gate

1. Set `NEXT_PUBLIC_SITE_URL` to the real origin (it falls back to `https://notnew.com`, the placeholder in `site.ts`) and rebuild: it is baked in at build time and feeds every canonical, sitemap URL and the markup.
2. Make sure `NEXT_PUBLIC_SITE_NAME` is unset (the temporary OnlyOld branding is gone; the default is NotNew), so titles and `og:site_name` are final.
3. Gate: the shared password redirects crawlers to `/enter`. Options: (a) remove `SITE_PASSWORD`; (b) let known crawlers through for `/finds/*`, `/categories/*`, `/sitemap*` and `robots.txt` only, verified by reverse DNS, keeping the rest private; (c) keep it closed until launch. Prefer (a) or (b) at launch, never user-agent matching alone, since the header is trivially faked.
4. Submit `/sitemap.xml` in Search Console and Bing Webmaster Tools; check the Rich Results test on a handful of finds.
5. Check the outside proxy (Caddy) passes `/robots.txt` and `/sitemap.xml` and does not add `X-Robots-Tag`.

## Open items (not in the first PR)

- Home, category and search titles/descriptions are generic; per-category descriptions come from the category blurb. Worth a pass on the top 50 category pages.
- Alert emails still link the bare `/finds/<id>`; it redirects. Switching them means loading the tree in `alerts/digest.ts`.
- Images: the cover is shown with a plain `<img>`; `alt` is the title. Descriptive alt text per photo would need per-photo captions.
- Duplicate finds: 307 titles repeat among listable finds. Distinct ids keep the addresses distinct, but near-duplicate pages are thin content; consider canonicalizing duplicates to one once the dedupe pass settles.
- Core Web Vitals and the page's server-render time have not been measured.
