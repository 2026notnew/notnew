import { prisma } from "@/lib/prisma";
import { SITE_NAME } from "@/lib/site";

/*
 * The "turn off" link in a message email, same shape as /alerts/off: GET shows a button (mail
 * scanners open links), POST (the button, or a mail app's one-click unsubscribe) turns message
 * emails off. The token alone decides whose; messages still arrive on the site.
 */

const page = (body: string, status = 200) =>
  new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Message emails · ${SITE_NAME}</title></head>
<body style="font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.25rem;color:#18181b">
<p style="font-weight:700;font-size:1.25rem;margin:0 0 1rem">${SITE_NAME}</p>${body}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  if (url.searchParams.get("done")) return page(`<p>Done: no more emails about messages. They still arrive on the site, and you can turn emails back on from your Account page.</p>`);
  const pref = t ? await prisma.userPreference.findUnique({ where: { messageToken: t }, select: { emailMessages: true } }) : null;
  if (!pref) return page(`<p>This link isn't valid any more. You can change email settings on your Account page.</p>`, 404);
  if (!pref.emailMessages) return page(`<p>Message emails are already off for you.</p>`);
  return page(`<p>Stop emailing you about new messages?</p>
<form method="post" action="/messages/off?t=${encodeURIComponent(esc(t))}"><button style="font:inherit;padding:.5rem 1rem;border-radius:.375rem;border:0;background:#18181b;color:#fff;cursor:pointer">Turn off message emails</button></form>`);
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  const r = t ? await prisma.userPreference.updateMany({ where: { messageToken: t }, data: { emailMessages: false } }) : { count: 0 };
  const oneClick = (await req.text()).includes("List-Unsubscribe=One-Click");
  if (oneClick) return new Response(r.count ? "unsubscribed" : "unknown", { status: r.count ? 200 : 404 });
  if (!r.count) return page(`<p>This link isn't valid any more.</p>`, 404);
  return Response.redirect(new URL(`/messages/off?done=1`, url), 303);
}
