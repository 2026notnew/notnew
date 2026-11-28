/**
 * Reads RSS 2.0 and Atom feeds into plain items: title, link, date, author,
 * the forum it was posted in, the post's text and its photos. Pure: no
 * network. scripts/sourcing.test.mjs runs it on sample feeds.
 */
import { decode, parsePrice } from "./listing-status";
import { norm } from "../sourcing/filters";

export type FeedItem = {
  id: string;
  link: string;
  title: string;
  publishedAt: Date | null;
  author: string | null;
  forum: string | null;
  text: string;
  images: string[];
};

function inner(block: string, names: string[]): string | null {
  for (const name of names) {
    const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    if (m) return decode(m[1]);
  }
  return null;
}

function attr(block: string, tagName: string, attrName: string, where?: RegExp): string | null {
  for (const m of block.matchAll(new RegExp(`<${tagName}\\b[^>]*>`, "gi"))) {
    if (where && !where.test(m[0])) continue;
    const a = m[0].match(new RegExp(`\\s${attrName}=["']([^"']+)["']`, "i"));
    if (a) return decode(a[1]);
  }
  return null;
}

// Smilies, emoji, avatars, tracking pixels and theme images aren't photos.
const NOT_A_PHOTO = /\/styles\/|smil|emoji|avatar|\/data\/assets\/|gravatar|pixel|spacer|^data:/i;

function photosIn(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tagText = m[0];
    const src =
      tagText.match(/\sdata-url=["']([^"']+)["']/i)?.[1] ??
      tagText.match(/\ssrc=["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    let url: string;
    try {
      url = new URL(decode(src), base).href;
    } catch {
      continue;
    }
    if (!/^https?:/i.test(url) || NOT_A_PHOTO.test(url)) continue;
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

function textOf(html: string): string {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .trim();
}

function dateOf(s: string | null): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "invalid@example.com (Rusty)" or "Rusty" → "Rusty". */
function authorOf(block: string): string | null {
  const creator = inner(block, ["dc:creator"]);
  if (creator) return creator;
  const atomName = block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i)?.[1];
  if (atomName) return decode(atomName);
  const rss = inner(block, ["author"]);
  if (!rss) return null;
  return rss.match(/\(([^)]+)\)/)?.[1]?.trim() ?? rss;
}

export function parseFeed(xml: string, base = "https://example.invalid/"): FeedItem[] {
  const out: FeedItem[] = [];
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)];
  for (const [block] of blocks) {
    const title = inner(block, ["title"]);
    const link =
      inner(block, ["link"]) ||
      attr(block, "link", "href", /rel=["']alternate["']/i) ||
      attr(block, "link", "href");
    if (!title || !link) continue;
    const html = inner(block, ["content:encoded", "content", "description", "summary"]) ?? "";
    const images = photosIn(html, link);
    for (const extra of [
      attr(block, "enclosure", "url", /image\//i),
      attr(block, "media:content", "url"),
      attr(block, "media:thumbnail", "url"),
    ]) {
      if (extra && !images.includes(extra)) images.push(extra);
    }
    out.push({
      id: inner(block, ["guid", "id"]) || link,
      link,
      title,
      publishedAt: dateOf(inner(block, ["pubDate", "published", "updated", "dc:date"])),
      author: authorOf(block),
      forum: inner(block, ["category"]) ?? attr(block, "category", "label") ?? attr(block, "category", "term"),
      text: textOf(html),
      images,
    });
  }
  return out;
}

/**
 * The asking price of a for-sale post: a dollar amount in the title, else
 * the one in the text next to "asking", "price", "OBO" or "firm", else the
 * first dollar amount in the text.
 */
export function askingPrice(title: string, text: string): number | null {
  const inTitle = parsePrice(title);
  if (inTitle !== null) return inTitle;
  const amounts = [...text.matchAll(/\$\s?(\d[\d,]*(?:\.\d\d)?)(?![\d,])/g)];
  if (!amounts.length) return null;
  const near = amounts.find((m) => {
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 24), at).toLowerCase();
    const after = text.slice(at + m[0].length, at + m[0].length + 14).toLowerCase();
    if (/(shipping|postage|freight|deposit)[^.$]*$/.test(before)) return false;
    return (
      /(asking|price|priced|sell(ing)? for|want(ing)?)[^.$]*$/.test(before) ||
      /^\s*(obo|o\.b\.o|firm|or best|takes it|shipped|plus|\+)/.test(after)
    );
  });
  const n = Number((near ?? amounts[0])[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Whether a saved search's query matches a post. "*" matches everything;
 * "lathe|drill press" matches either; words within one choice must all
 * appear as whole words, in any order.
 */
export function matchesQuery(text: string, query: string): boolean {
  const q = query.trim();
  if (!q || q === "*") return true;
  const hay = ` ${norm(text)} `;
  return q.split("|").some((choice) => {
    const words = norm(choice).split(" ").filter(Boolean);
    return words.length > 0 && words.every((w) => hay.includes(` ${w} `));
  });
}
