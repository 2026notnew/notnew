/**
 * The Theme table (the keyword groups the category suggester counts).
 *
 *   --seed           copy config/import-finds.json themes in (skips ones already there)
 *   --list           every theme, its source and how many items it claims now
 *   --export FILE    unthemed Curiosities titles + current themes, for the Claude scout
 *   --add FILE       [{ "theme", "keywords": [], "category"? }] appended as source
 *                    "claude" (or --source words|staff); themes claiming < 5 items are
 *                    refused. "category" (a key) links the theme to an existing
 *                    category with no theme yet, so its items route there
 *                    instead of being suggested as a new category.
 *   --dry-run        with --add: report only
 *
 * Usage: npx tsx scripts/themes.ts --list
 */
import { readFileSync, writeFileSync } from "node:fs";
import { CONFIG_THEMES, SUGGEST, themeOf, type ThemeRule } from "../src/lib/children";

const MIN_CLAIM = 5;

async function main() {
  const arg = (f: string) => {
    const i = process.argv.indexOf(f);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const has = (f: string) => process.argv.includes(f);
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes, loadThemes } = await import("../src/lib/themes-db");

  const items = async () => [
    ...(await prisma.find.findMany({ where: { status: { not: "REJECTED" } }, select: { category: true, title: true, theme: true } })),
    ...(await prisma.queueItem.findMany({ where: { status: { in: ["POOL", "QUEUED"] } }, select: { category: true, title: true, theme: true } })),
  ];

  if (has("--seed")) {
    const added = await addThemes(prisma, CONFIG_THEMES, "config");
    console.log(`seeded ${added.length}: ${added.join(", ") || "(all there already)"}`);
  }

  if (has("--list")) {
    const rows = await prisma.theme.findMany({ orderBy: { position: "asc" } });
    const rules = await loadThemes(prisma, { fresh: true });
    const all = await items();
    for (const r of rows) {
      const n = all.filter((it) => themeOf(it, rules) === r.theme).length;
      console.log(`${String(r.position).padStart(3)} ${r.theme.padEnd(24)} ${String(n).padStart(4)} items  [${r.source}]  ${r.keywords.slice(0, 8).join(", ")}${r.keywords.length > 8 ? "…" : ""}`);
    }
  }

  const out = arg("--export");
  if (out) {
    const rules = await loadThemes(prisma, { fresh: true });
    const titles = (await items()).filter((it) => SUGGEST.moveFrom.includes(it.category) && !themeOf(it, rules)).map((it) => it.title);
    writeFileSync(out, JSON.stringify({ themes: rules, unthemed: titles }, null, 2));
    console.log(`${titles.length} unthemed ${SUGGEST.moveFrom.join("/")} titles, ${rules.length} themes -> ${out}`);
  }

  const inFile = arg("--add");
  if (inFile) {
    const source = (arg("--source") ?? "claude") as "claude" | "words" | "staff";
    const proposed = (JSON.parse(readFileSync(inFile, "utf8")) as (Partial<ThemeRule> & { category?: string })[]).filter(
      (r): r is ThemeRule & { category?: string } => typeof r.theme === "string" && Array.isArray(r.keywords),
    );
    const rules = await loadThemes(prisma, { fresh: true });
    const all = (await items()).filter((it) => !themeOf(it, rules));
    const keep: ThemeRule[] = [];
    for (const r of proposed) {
      const claims = all.filter((it) => themeOf({ title: it.title }, [r]) !== null);
      const ok = claims.length >= MIN_CLAIM;
      console.log(`  ${ok ? "add " : "skip"} ${r.theme}: claims ${claims.length} unthemed items  e.g. ${claims.slice(0, 3).map((c) => c.title.slice(0, 40)).join(" | ")}`);
      if (ok) keep.push(r);
    }
    const added = has("--dry-run") ? keep.map((k) => k.theme) : await addThemes(prisma, keep, source);
    console.log(`added ${added.length} of ${proposed.length}${has("--dry-run") ? " (dry run)" : ""}: ${added.join(", ")}`);
    for (const r of proposed.filter((p) => p.category && added.includes(p.theme.toLowerCase()))) {
      const cat = await prisma.category.findUnique({ where: { key: r.category! }, select: { key: true, theme: true } });
      if (!cat || cat.theme) {
        console.log(`  not linked ${r.theme} -> ${r.category}: ${cat ? `already has theme ${cat.theme}` : "no such category"}`);
        continue;
      }
      if (has("--dry-run")) continue;
      await prisma.$transaction([
        prisma.category.update({ where: { key: cat.key }, data: { theme: r.theme.toLowerCase() } }),
        prisma.categoryLog.create({
          data: { action: "SET_THEME", categoryKey: cat.key, detail: { theme: r.theme.toLowerCase(), why: `theme ${source} linked to existing category` }, actorName: "NotNew Staff" },
        }),
      ]);
      console.log(`  linked ${r.theme} -> ${cat.key}`);
    }
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
