# Opening notnew.com to the public

Two separate switches keep the live site private. Lift them one at a time, in this order, and only on Chris's typed yes.

## 1. Password gate (people can see the site)

- **Lift:** on the live server remove `SITE_PASSWORD` from `~/notnew-server/app/.env.local` (leave `SITE_GATE_SECRET`), restart the app service, then check `/`, `/finds`, `/robots.txt`, `/sitemap.xml` return 200 without a cookie. See `site-gate.md`.
- **Undo:** put `SITE_PASSWORD=<old password>` back and restart. Visitors are sent to `/enter` again.

## 2. `noindex` (search engines may list the site)

The header is set by Caddy on the live server, not by the app. Keep it for a few days after step 1 so problems can be fixed before anything is indexed.

- **Lift:** delete the `header X-Robots-Tag "noindex, nofollow"` line from the notnew.com block of the Caddyfile, `sudo systemctl reload caddy`, then `curl -sI https://notnew.com/ | grep -i x-robots` must print nothing.
- **Undo:** add the line back and reload. Pages already indexed drop out over days to weeks, so do not lift this early.

## Checks before step 2 (from `seo.md`)

- `robots.txt` names `https://notnew.com/sitemap.xml`; canonicals and sitemap URLs start `https://notnew.com`; `NEXT_PUBLIC_SITE_NAME` unset.
- Then submit the sitemap in Google Search Console and Bing Webmaster Tools.
