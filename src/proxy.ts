import { NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { GATE_COOKIE, gateEnabled, gateToken, isInsideHost } from "@/lib/site-gate";

// Routes that require an authenticated user. Browsing/reading stays public;
// submitting, voting, commenting, and admin are gated.
// /submit is gated in-page with a friendly sign-in prompt rather than a hard
// 404, so it stays out of this list. APIs and admin hard-protect.
const isProtectedRoute = createRouteMatcher([
  "/admin(.*)",
  "/api/finds(.*)",
  "/api/votes(.*)",
  "/api/comments(.*)",
  "/api/flags(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  // Outside visitors need the shared password first (src/lib/site-gate.ts); the house doesn't.
  // Visitors can fake the Host header, so the outside proxy's stamp always counts as outside.
  const outside = req.headers.get("x-notnew-outside") === "1" || !isInsideHost(req.headers.get("host"));
  // The email's unsubscribe link must work without the password: mail apps post to it
  // unattended, and its token alone decides what it does.
  // /api/ses-events is where Amazon SNS posts bounce and complaint events; it checks the message signature itself.
  const open = ["/enter", "/alerts/off", "/messages/off", "/api/ses-events"].includes(req.nextUrl.pathname);
  if (gateEnabled() && outside && !open) {
    if (req.cookies.get(GATE_COOKIE)?.value !== (await gateToken())) {
      const to = new URL("/enter", req.url);
      to.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
      return NextResponse.redirect(to);
    }
  }
  if (isProtectedRoute(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Skip Next internals and static files, but always run on API routes
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
