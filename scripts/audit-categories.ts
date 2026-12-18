/**
 * Read-only category audit (2026-12-17). For every approved Find and queued
 * QueueItem: which theme keywords its title hits, and whether any of them
 * belong to its own category's line (itself, ancestors, descendants).
 * Writes JSON for review; changes nothing.
 *
 * Usage: npx tsx scripts/audit-categories.ts out.json
 */
import { writeFileSync } from "node:fs";

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const { guarded, keywordHit } = await import("../src/lib/keywords");
  const { words } = await import("../src/lib/posters");
  const rules = await loadThemes(prisma, { fresh: true });
  const cats = await prisma.category.findMany({ select: { key: true, label: true, parentKey: true, theme: true } });
  const byKey = new Map(cats.map((c) => [c.key, c]));
  const catOfTheme = new Map(cats.filter((c) => c.theme).map((c) => [c.theme!, c.key]));
  const line = (k: string) => {
    const s = new Set<string>();
    for (let c = byKey.get(k); c; c = c.parentKey ? byKey.get(c.parentKey) : undefined) s.add(c.key);
    const down = [k];
    while (down.length) { const x = down.pop()!; for (const c of cats) if (c.parentKey === x) { s.add(c.key); down.push(c.key); } }
    return s;
  };
  const lines = new Map(cats.map((c) => [c.key, line(c.key)]));
  const finds = await prisma.find.findMany({ where: { status: "APPROVED" }, select: { id: true, title: true, category: true } });
  const queue = await prisma.queueItem.findMany({ where: { status: "QUEUED" }, select: { id: true, title: true, category: true, sourceName: true } });
  const items = [...finds.map((f) => ({ ...f, kind: "find" })), ...queue.map((q) => ({ ...q, kind: "queue" }))];
  const out = [];
  for (const it of items) {
    const t = guarded(words(it.title));
    const hits: { theme: string; kw: string; cat: string | null }[] = [];
    for (const r of rules) {
      const kw = r.keywords.find((k) => keywordHit(t, k));
      if (kw) hits.push({ theme: r.theme, kw, cat: catOfTheme.get(r.theme) ?? null });
    }
    out.push({ ...it, hits });
  }
  writeFileSync(process.argv[2], JSON.stringify({ cats, lines: Object.fromEntries([...lines].map(([k, v]) => [k, [...v]])), items: out }));
  console.log(`${items.length} items, ${rules.length} themes`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
export {};
