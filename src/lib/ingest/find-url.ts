/** Same listing, same key: host + path, no query, no trailing slash, any case. */
export function externalIdFor(url: URL): string {
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
  return `${url.hostname.replace(/^www\./, "").toLowerCase()}${path.toLowerCase()}`;
}

/**
 * The real address of a find whose URL has a second, full URL glued inside it.
 *
 * The 2026-12-20 finder batch built Shopify-style URLs from WooCommerce handles that
 * were already full URLs, giving "https://shop/products/https://shop/product/x/".
 * Those 404, so the Too Late check read 540 live finds as gone. Only an inner URL on
 * the same shop is taken: a different host could be a redirect wrapper, not this bug.
 */
export function unwrapDoubledUrl(url: string): string {
  const m = /^https?:\/\/[^/?#]+\/(?:[^?#]*?\/)?(https?(?::|%3A)(?:\/|%2F){2}.+)$/i.exec(url);
  if (!m || !URL.canParse(url)) return url;
  let inner = m[1];
  if (/^https?%3A/i.test(inner)) {
    try {
      inner = decodeURIComponent(inner);
    } catch {
      return url;
    }
  }
  if (!URL.canParse(inner)) return url;
  const host = (u: string) => new URL(u).hostname.replace(/^www\./i, "").toLowerCase();
  return host(inner) === host(url) ? new URL(inner).href : url;
}
