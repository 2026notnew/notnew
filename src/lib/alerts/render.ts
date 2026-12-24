/**
 * The new-finds email as HTML and plain text. Pure: the sender and the tests
 * call it alike. Sections are generic so later alerts (a saved find about to
 * sell, a followed search, a price drop) add a section rather than a template.
 * Plain HTML tables and inline styles, because mail apps ignore stylesheets.
 */

export type DigestItem = {
  id: string;
  title: string;
  url: string; // the find's page on the site
  image: string | null;
  price: string | null; // already formatted for the reader
  place: string | null; // "eBay · Leeds, UK"
  note?: string | null; // a section's own line, e.g. "Was $450"
  kind?: string; // AlertSent.kind when it differs from the section's
};

export type DigestSection = {
  kind: string; // AlertSent.kind for these items
  title: string;
  items: DigestItem[];
  more?: { count: number; url: string } | null; // more than fitted
};

export type Digest = {
  siteName: string;
  siteUrl: string;
  subject: string;
  intro: string;
  sections: DigestSection[];
  settingsUrl: string;
  unsubscribeUrl: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "3 new finds in Watches and Posters" style subject, from the sections. */
export function subjectFor(siteName: string, sections: DigestSection[], labels: string[]): string {
  const n = sections.reduce((a, s) => a + s.items.length + (s.more?.count ?? 0), 0);
  const where = labels.length === 0 ? "" : labels.length <= 2 ? ` in ${labels.join(" and ")}` : ` in ${labels.slice(0, 2).join(", ")} and more`;
  return `${n} new ${n === 1 ? "find" : "finds"}${where} · ${siteName}`;
}

function itemHtml(it: DigestItem): string {
  const img = it.image
    ? `<img src="${esc(it.image)}" alt="" width="96" height="96" style="display:block;width:96px;height:96px;object-fit:cover;border-radius:6px;border:0">`
    : `<div style="width:96px;height:96px;border-radius:6px;background:#f4f4f5"></div>`;
  const meta = [it.price, it.place].filter(Boolean).map((x) => esc(x as string)).join(" · ");
  return `<tr>
<td width="96" valign="top" style="padding:0 14px 16px 0"><a href="${esc(it.url)}">${img}</a></td>
<td valign="top" style="padding:0 0 16px 0;font:15px/1.4 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#18181b">
<a href="${esc(it.url)}" style="color:#18181b;font-weight:600;text-decoration:none">${esc(it.title)}</a>
${meta ? `<div style="color:#52525b;font-size:13px;margin-top:4px">${meta}</div>` : ""}
${it.note ? `<div style="color:#b45309;font-size:13px;margin-top:4px">${esc(it.note)}</div>` : ""}
</td></tr>`;
}

export function renderHtml(d: Digest): string {
  const sections = d.sections
    .filter((s) => s.items.length)
    .map(
      (s) => `<h2 style="font:600 13px/1.4 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#71717a;margin:28px 0 14px">${esc(s.title)}</h2>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%">${s.items.map(itemHtml).join("")}</table>
${s.more && s.more.count > 0 ? `<p style="margin:0 0 8px;font:14px -apple-system,Segoe UI,Helvetica,Arial,sans-serif"><a href="${esc(s.more.url)}" style="color:#18181b">See ${s.more.count} more →</a></p>` : ""}`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(d.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<div style="max-width:560px;margin:0 auto;padding:24px 20px">
<a href="${esc(d.siteUrl)}" style="font:700 20px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#18181b;text-decoration:none">${esc(d.siteName)}</a>
<p style="font:15px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#3f3f46;margin:12px 0 0">${esc(d.intro)}</p>
${sections}
<p style="font:12px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#a1a1aa;margin:32px 0 0;border-top:1px solid #e4e4e7;padding-top:14px">
You get this because you turned on new-finds email. <a href="${esc(d.settingsUrl)}" style="color:#71717a">Change how often</a> · <a href="${esc(d.unsubscribeUrl)}" style="color:#71717a">Unsubscribe</a>
</p></div></body></html>`;
}

export function renderText(d: Digest): string {
  const out = [d.siteName, "", d.intro];
  for (const s of d.sections) {
    if (!s.items.length) continue;
    out.push("", s.title.toUpperCase(), "");
    for (const it of s.items) {
      out.push(it.title, [it.price, it.place].filter(Boolean).join(" · "), ...(it.note ? [it.note] : []), it.url, "");
    }
    if (s.more && s.more.count > 0) out.push(`See ${s.more.count} more: ${s.more.url}`);
  }
  out.push("", `Change how often: ${d.settingsUrl}`, `Unsubscribe: ${d.unsubscribeUrl}`);
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}
