/**
 * The seller's own description of a listing, fetched from its page when the
 * importer didn't keep one. One plain GET (Shopify's product JSON first), 10s
 * timeout, null on any failure: a shop that blocks us just means the writer
 * works from the facts alone, as before.
 */
import { sellerTextFromPage, shopifyJsUrl, shopifyText } from "@/lib/ingest/page-images";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function get(url: string, accept: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept }, redirect: "follow", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    return (await r.text()).slice(0, 2_000_000);
  } catch {
    return null;
  }
}

export async function fetchSellerText(url: string | null | undefined): Promise<string | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const js = shopifyJsUrl(url);
  if (js) {
    const body = await get(js, "application/json");
    if (body) {
      try {
        const t = shopifyText(JSON.parse(body));
        if (t) return t;
      } catch {}
    }
  }
  const html = await get(url, "text/html");
  return html ? sellerTextFromPage(html) : null;
}
