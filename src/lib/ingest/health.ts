import type { SourceSite } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Record whether a source answered or blocked us, for the badge on
 * Admin > Sources. Called once per request at most, so it stays cheap at
 * these rates. Blocks are also logged. Never throws.
 */
export async function noteSourceHealth(
  source: SourceSite,
  blocked: boolean,
  note: string | null = null,
): Promise<void> {
  try {
    if (blocked) console.warn(`${source} blocked this server: ${note ?? "no detail"}`);
    const now = new Date();
    const prev = await prisma.sourceHealth.findUnique({ where: { source } });
    const since = prev && prev.blocked === blocked ? prev.since : now;
    await prisma.sourceHealth.upsert({
      where: { source },
      create: { source, blocked, since: now, checkedAt: now, note },
      update: { blocked, since, checkedAt: now, note },
    });
  } catch (e) {
    console.error(`couldn't record ${source} health:`, e);
  }
}
