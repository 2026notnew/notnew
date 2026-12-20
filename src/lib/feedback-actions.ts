"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { requireStaff } from "@/lib/admin";
import { cleanFeedback, FEEDBACK_PENDING_CAP } from "@/lib/feedback";

export type FeedbackState = { error?: string; ok?: boolean } | null;

export async function submitFeedback(_prev: FeedbackState, formData: FormData): Promise<FeedbackState> {
  const user = await getCurrentUser();
  if (user && user.status !== "ACTIVE") {
    return { error: "Your account can't do that right now. If you think this is a mistake, contact support." };
  }
  const clean = cleanFeedback({
    body: formData.get("body"),
    page: formData.get("page"),
    website: formData.get("website"),
  });
  // Honeypot hit: answer as if it worked so the bot learns nothing.
  if (clean === null) return { ok: true };
  if ("error" in clean) return clean;

  const [pending, dupe] = await Promise.all([
    prisma.feedback.count({ where: { status: "PENDING" } }),
    prisma.feedback.findFirst({ where: { status: "PENDING", body: clean.body }, select: { id: true } }),
  ]);
  if (dupe) return { ok: true };
  if (pending >= FEEDBACK_PENDING_CAP) return { error: "We're catching up on feedback. Please try again later." };

  await prisma.feedback.create({ data: { ...clean, userId: user?.id ?? null } });
  revalidatePath("/admin/feedback");
  return { ok: true };
}

async function review(formData: FormData, status: "APPROVED" | "DENIED") {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  await prisma.feedback.updateMany({
    where: { id, status: "PENDING" },
    data: { status, note, reviewedAt: new Date() },
  });
  revalidatePath("/admin/feedback");
  revalidatePath("/admin");
}

export async function approveFeedback(formData: FormData): Promise<void> {
  await review(formData, "APPROVED");
}

export async function denyFeedback(formData: FormData): Promise<void> {
  await review(formData, "DENIED");
}

/** Puts an approved, denied or done row back in the pending queue. */
export async function reopenFeedback(formData: FormData): Promise<void> {
  await requireStaff();
  const id = String(formData.get("id") ?? "");
  await prisma.feedback.update({
    where: { id },
    data: { status: "PENDING", reviewedAt: null, doneAt: null },
  });
  revalidatePath("/admin/feedback");
  revalidatePath("/admin");
}
