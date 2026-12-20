import { isStaff } from "@/lib/admin";
import { approvedFeedback } from "@/lib/feedback-db";

export async function GET() {
  if (!(await isStaff())) return new Response("Not found", { status: 404 });
  return Response.json(await approvedFeedback(), { headers: { "Cache-Control": "no-store" } });
}
