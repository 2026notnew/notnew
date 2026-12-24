import { prisma } from "@/lib/prisma";
import { SITE_NAME } from "@/lib/site";

/*
 * The unsubscribe link in the new-finds email. GET only shows a button, because
 * mail scanners open links on their own; POST (the button, or a mail app's
 * one-click unsubscribe, RFC 8058) turns the email off. The token alone
 * decides whose, so no sign-in or site password is needed (see proxy.ts).
 */

const page = (body: string, status = 200) =>
  new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Email settings · ${SITE_NAME}</title></head>
<body style="font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.25rem;color:#18181b">
<p style="font-weight:700;font-size:1.25rem;margin:0 0 1rem">${SITE_NAME}</p>${body}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  if (url.searchParams.get("done")) return page(`<p>Done: no more new-finds email. You can turn it back on from your Account page.</p>`);
  const pref = t ? await prisma.userPreference.findUnique({ where: { alertToken: t }, select: { alertFrequency: true } }) : null;
  if (!pref) return page(`<p>This unsubscribe link isn't valid any more. You can change email settings on your Account page.</p>`, 404);
  if (pref.alertFrequency === "OFF") return page(`<p>New-finds email is already off for you.</p>`);
  return page(`<p>Stop the new-finds email?</p>
<form method="post" action="/alerts/off?t=${encodeURIComponent(esc(t))}"><button style="font:inherit;padding:.5rem 1rem;border-radius:.375rem;border:0;background:#18181b;color:#fff;cursor:pointer">Unsubscribe</button></form>`);
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  const r = t ? await prisma.userPreference.updateMany({ where: { alertToken: t }, data: { alertFrequency: "OFF" } }) : { count: 0 };
  // A mail app's one-click post wants a plain 200; the button gets the confirmation page.
  const oneClick = (await req.text()).includes("List-Unsubscribe=One-Click");
  if (oneClick) return new Response(r.count ? "unsubscribed" : "unknown", { status: r.count ? 200 : 404 });
  if (!r.count) return page(`<p>This unsubscribe link isn't valid any more.</p>`, 404);
  return Response.redirect(new URL(`/alerts/off?done=1`, url), 303);
}
