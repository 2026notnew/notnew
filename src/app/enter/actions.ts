"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, GATE_DAYS, gateToken, safeNext } from "@/lib/site-gate";

export async function enterSite(formData: FormData): Promise<void> {
  const next = safeNext(String(formData.get("next") ?? ""));
  const given = String(formData.get("password") ?? "").trim();
  const expected = process.env.SITE_PASSWORD ?? "";
  if (!expected || given.toLowerCase() !== expected.toLowerCase()) {
    // A pause per wrong guess keeps a script from trying thousands of passwords quickly.
    await new Promise((r) => setTimeout(r, 1500));
    redirect(`/enter?next=${encodeURIComponent(next)}&wrong=1`);
  }
  const h = await headers();
  (await cookies()).set(GATE_COOKIE, await gateToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: h.get("x-forwarded-proto") === "https",
    maxAge: GATE_DAYS * 24 * 60 * 60,
    path: "/",
  });
  redirect(next);
}
