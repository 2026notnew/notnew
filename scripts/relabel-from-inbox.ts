/**
 * Items the importer dropped into Curiosities although the finder had labelled
 * them ("Books", "Comics", "Toys"): looks each one's label up in the inbox
 * files it came from (by URL), maps it the way the importer now does
 * (config/import-finds.json "labels", then category label or slug), and routes
 * it on down to the matching child.
 *
 * Usage: npx tsx scripts/relabel-from-inbox.ts [--apply]
 */
import { linked } from "../src/lib/member-listings";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const HOME = join(process.cwd(), "..");
const DIRS = ["inbox", "inbox/done", "inbox-bulk", "inbox-bulk/done", "inbox-feeds", "inbox-feeds/done", "inbox-repo"];

function* jsonFiles(dir: string): Generator<string> {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    const p = join(dir, n);
    if (n.endsWith(".json")) yield p;
    else if (statSync(p).isDirectory() && dir.endsWith("inbox-repo")) yield* jsonFiles(p);
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { loadThemes } = await import("../src/lib/themes-db");
  const { routeToThemed } = await import("../src/lib/children");
  const rules = JSON.parse(readFileSync("config/import-finds.json", "utf8")) as { labels: Record<string, string> };
  const cats = await prisma.category.findMany({ select: { key: true, slug: true, label: true, theme: true, parentKey: true } });
  const byName = new Map<string, string>();
  for (const c of cats) byName.set(c.label.toLowerCase(), c.key).set(c.slug, c.key);
  const keyFor = (label: string) => {
    const l = label.trim().toLowerCase();
    const k = rules.labels[l] ?? byName.get(l);
    return k && cats.some((c) => c.key === k) ? k : null;
  };
  const labelOf = new Map<string, string>();
  for (const d of DIRS) {
    for (const f of jsonFiles(join(HOME, d))) {
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(f, "utf8"));
      } catch {
        continue;
      }
      const items = Array.isArray(data) ? data : ((data as { finds?: unknown[] })?.finds ?? []);
      for (const it of items as { url?: string; category?: string }[]) {
        if (!it?.url || !it.category) continue;
        try {
          labelOf.set(new URL(it.url).href, it.category);
        } catch {}
      }
    }
  }
  console.log(`${labelOf.size} labelled URLs in the inbox files`);
  const themed = cats.filter((c) => c.theme);
  const rulesT = await loadThemes(prisma, { fresh: true });
  const [finds, queue] = await Promise.all([
    prisma.find.findMany({ where: { category: "CURIOSITIES", status: { not: "REJECTED" } }, select: { id: true, url: true, title: true } }),
    prisma.queueItem.findMany({ where: { category: "CURIOSITIES", status: { in: ["POOL", "QUEUED"] } }, select: { id: true, url: true, title: true } }),
  ]);
  const moves = new Map<string, { f: string[]; q: string[]; ex: string[] }>();
  const unmapped = new Map<string, number>();
  const plan = (kind: "f" | "q", x: { id: string; url: string; title: string }) => {
    const label = labelOf.get(x.url);
    if (!label) return;
    const k = keyFor(label);
    if (!k || k === "CURIOSITIES") {
      if (label.toLowerCase() !== "curiosities") unmapped.set(label.toLowerCase(), (unmapped.get(label.toLowerCase()) ?? 0) + 1);
      return;
    }
    const to = routeToThemed(k, { title: x.title }, themed, rulesT);
    const m = moves.get(to) ?? { f: [], q: [], ex: [] };
    m[kind].push(x.id);
    if (m.ex.length < 3) m.ex.push(x.title.slice(0, 60));
    moves.set(to, m);
  };
  for (const f of linked(finds)) plan("f", f);
  for (const q of queue) plan("q", q);
  let n = 0;
  for (const [to, m] of [...moves].sort((a, b) => b[1].f.length + b[1].q.length - a[1].f.length - a[1].q.length)) {
    n += m.f.length + m.q.length;
    console.log(`${to}: ${m.f.length} finds, ${m.q.length} queue  e.g. ${m.ex.join(" | ")}`);
    if (!apply) continue;
    await prisma.find.updateMany({ where: { id: { in: m.f } }, data: { category: to } });
    await prisma.queueItem.updateMany({ where: { id: { in: m.q } }, data: { category: to } });
    await prisma.categoryLog.create({ data: { action: "MOVE_ITEMS", categoryKey: to, actorName: "NotNew Staff", detail: { from: "CURIOSITIES", via: "finder label", finds: m.f.length, queue: m.q.length } } });
  }
  console.log(`${n} items ${apply ? "moved" : "would move"}; labels with no category yet: ${[...unmapped].sort((a, b) => b[1] - a[1]).map(([l, c]) => `${l} ${c}`).join(", ")}`);
  if (apply) {
    const { assignModels } = await import("../src/lib/models-db");
    console.log(`chips: ${await assignModels(prisma)} items updated`);
  }
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
