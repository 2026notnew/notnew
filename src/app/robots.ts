import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// Click-throughs, accounts, moderation and search results are not for crawlers.
// /go in particular makes the site re-check the seller's listing on every hit.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/go/", "/admin", "/account", "/alerts", "/messages", "/enter", "/search", "/api/"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
