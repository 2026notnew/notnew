/**
 * One-off (2026-12-25): Photography and Clothing & Jewelry branches, nested
 * under maker or parent per Chris's rules, reusing every node already live:
 *   Photography > Cameras > Leica | Nikon | Canon (exist) > body type
 *   Photography > Lenses > Leica | Nikon | Canon > mount
 *   Photography > Accessories > Leica | Nikon | Canon
 *   Clothing & Jewelry > Women's | Men's (exist) > garment type
 *     (Women's > Dresses & Suits exists; it gets a theme so routing reaches it)
 *   Clothing & Jewelry > Bags & Accessories (exists) > Handbags, Luggage & Trunks, Belts, Scarves
 *   Clothing & Jewelry > Jewelry (exists) > Costume, Fine; Rings (exists) moves under Fine
 * The label paths match the waiting Duet files (finds-2026-12-24-d*,
 * finds-2026-12-25-{leica,nikon,canon}*), which the importer's tree-path
 * match files directly. Unisex > Outerwear / Tops / Workwear (Dec 16) are
 * left as they are: unisex is its own axis, not a copy of Women's or Men's.
 *
 * Undo: scripts/photo-clothing-tree-undo.ts
 * Usage (from app/): node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/photo-clothing-tree.ts [--apply]
 */
import type { Node } from "./salvage-nautical-trains-tree";

export const BATCH = "photo-clothing-2026-12-25";
export const ACTOR = "NotNew Staff";

// Order is the sort order among siblings and the Theme order (first match wins).
export const NODES: Node[] = [
  { key: "CAMERAS_LEICA_SCREW", slug: "leica-screw-mount", label: "Screw-mount", parentKey: "CAMERAS_LEICA", theme: "leica screw mount cameras", keywords: ["leica iiif", "leica iiig", "leica iiic", "leica iic", "leica ic", "leica if", "leica ig", "leica iii", "leica ii", "leica standard", "barnack leica"] },
  { key: "CAMERAS_LEICA_M", slug: "leica-m", label: "M-mount", parentKey: "CAMERAS_LEICA", theme: "leica m cameras", keywords: ["leica m3", "leica m2", "leica m1", "leica m4", "leica m5", "leica m6", "leica m7", "leica mp", "leica m4-p", "leica m4-2", "leica mda", "leica m8", "leica m9", "leica m10", "leica m11"] },
  { key: "CAMERAS_LEICA_SLR", slug: "leica-slr", label: "SLR", parentKey: "CAMERAS_LEICA", theme: "leica slr cameras", keywords: ["leicaflex", "leica r3", "leica r4", "leica r5", "leica r6", "leica r6.2", "leica r7", "leica r8", "leica r9", "leica r-e", "leica sl"] },
  { key: "CAMERAS_LEICA_COMPACT", slug: "leica-compact", label: "Compact", parentKey: "CAMERAS_LEICA", theme: "leica compact cameras", keywords: ["leica minilux", "leica cm", "leica minizoom", "leica mini", "leica z2x", "leica c1", "leica c2", "leica c3", "leica d-lux", "leica x1", "leica x2", "leica x vario", "leica q", "leica q2", "leica q3"] },

  { key: "CAMERAS_NIKON_SLR", slug: "nikon-slr", label: "SLR", parentKey: "CAMERAS_NIKON", theme: "nikon slr cameras", keywords: ["nikon f", "nikon f2", "nikon f3", "nikon f4", "nikon f5", "nikon f6", "nikkormat", "nikon fm", "nikon fm2", "nikon fm3a", "nikon fe", "nikon fe2", "nikon fa", "nikon photomic"] },
  { key: "CAMERAS_NIKON_RF", slug: "nikon-rangefinder", label: "Rangefinder", parentKey: "CAMERAS_NIKON", theme: "nikon rangefinder cameras", keywords: ["nikon s2", "nikon s3", "nikon s4", "nikon sp", "nikon s", "nikon m", "nikon i", "nikon rangefinder"] },
  { key: "CAMERAS_NIKON_UNDERWATER", slug: "nikon-underwater", label: "Underwater", parentKey: "CAMERAS_NIKON", theme: "nikonos", keywords: ["nikonos"] },

  { key: "CAMERAS_CANON_RF", slug: "canon-rangefinder", label: "Rangefinder", parentKey: "CAMERAS_CANON", theme: "canon rangefinder cameras", keywords: ["canon 7", "canon 7s", "canon p", "canon vt", "canon vi-l", "canon vi-t", "canon iv sb", "canon ivsb", "canon iii", "canon ii", "hansa canon", "kwanon", "canon l1", "canon l2", "canon l3", "canon rangefinder"] },
  { key: "CAMERAS_CANON_SLR", slug: "canon-slr", label: "SLR", parentKey: "CAMERAS_CANON", theme: "canon slr cameras", keywords: ["canon f-1", "canon f1", "canonflex", "canon ftb", "canon ae-1", "canon a-1", "canon at-1", "canon av-1", "canon t90", "canon eos", "canon pellix", "canon fx", "canon ft"] },

  { key: "LENSES_LEICA", slug: "leica-lenses", label: "Leica", parentKey: "PHOTO_LENSES", theme: "leica lenses", keywords: ["summicron", "summilux", "noctilux", "elmarit", "summarit", "summaron", "summitar", "hektor", "thambar"], childAxis: "mount" },
  { key: "LENSES_LEICA_SCREW", slug: "leica-screw-mount-lenses", label: "Screw-mount", parentKey: "LENSES_LEICA", theme: "leica screw mount lenses", keywords: ["ltm lens", "m39 lens", "leica screw mount lens"] },
  { key: "LENSES_LEICA_M", slug: "leica-m-lenses", label: "M-mount", parentKey: "LENSES_LEICA", theme: "leica m lenses", keywords: ["leica m lens", "m-mount lens", "summicron-m", "summilux-m", "elmarit-m", "noctilux-m", "tri-elmar"] },
  { key: "LENSES_LEICA_R", slug: "leica-r-lenses", label: "R-mount", parentKey: "LENSES_LEICA", theme: "leica r lenses", keywords: ["leica r lens", "summicron-r", "summilux-r", "elmarit-r", "apo-telyt-r", "vario-elmar-r"] },
  { key: "LENSES_LEICA_VISOFLEX", slug: "visoflex", label: "Visoflex", parentKey: "LENSES_LEICA", theme: "visoflex", keywords: ["visoflex", "telyt"] },

  { key: "LENSES_NIKON", slug: "nikon-lenses", label: "Nikon", parentKey: "PHOTO_LENSES", theme: "nikon lenses", keywords: ["nikkor lens", "nikkor-s", "nikkor-h", "nikkor-p", "nikkor-q", "nikkor-o"], childAxis: "mount" },
  { key: "LENSES_NIKON_F", slug: "nikon-f-mount-lenses", label: "F-mount", parentKey: "LENSES_NIKON", theme: "nikon f lenses", keywords: ["nikon f mount lens", "f-mount lens", "nikkor ai", "nikkor ai-s", "nikkor ais", "pre-ai nikkor", "nikkor afs", "nikkor af-s"] },
  { key: "LENSES_NIKON_RF", slug: "nikon-rangefinder-lenses", label: "Rangefinder", parentKey: "LENSES_NIKON", theme: "nikon rangefinder lenses", keywords: ["nikon s mount lens", "nikkor s mount", "nikkor rangefinder", "nikkor ltm"] },

  { key: "LENSES_CANON", slug: "canon-lenses", label: "Canon", parentKey: "PHOTO_LENSES", theme: "canon lenses", keywords: ["canon lens", "canon fd", "canon fl", "canon ef lens", "serenar"], childAxis: "mount" },
  { key: "LENSES_CANON_FD", slug: "canon-fd-fl-lenses", label: "FD & FL", parentKey: "LENSES_CANON", theme: "canon fd lenses", keywords: ["canon fd", "canon nfd", "canon new fd", "canon fl", "fd mount", "fl mount"] },
  { key: "LENSES_CANON_SCREW", slug: "canon-screw-mount-lenses", label: "Screw-mount", parentKey: "LENSES_CANON", theme: "canon screw mount lenses", keywords: ["serenar", "canon ltm", "canon m39", "canon 50mm f/0.95", "canon dream lens"] },
  { key: "LENSES_CANON_EF", slug: "canon-ef-lenses", label: "EF", parentKey: "LENSES_CANON", theme: "canon ef lenses", keywords: ["canon ef", "ef mount", "canon l lens"] },

  { key: "PHOTO_ACCESSORIES", slug: "photo-accessories", label: "Accessories", parentKey: "PHOTOGRAPHY", theme: "photo accessories", keywords: ["camera accessory", "camera accessories", "lens hood", "rangefinder viewfinder", "camera case", "light meter", "exposure meter", "camera strap", "flash gun", "camera grip"], childAxis: "maker" },
  { key: "PHOTO_ACCESSORIES_LEICA", slug: "leica-accessories", label: "Leica", parentKey: "PHOTO_ACCESSORIES", theme: "leica accessories", keywords: ["leicavit", "leicameter", "leica motor", "leica winder", "leica finder", "leica hood", "leica grip", "leica case", "sbooi", "sbloo", "fookh", "ooyfr", "itooy", "leitz hood"] },
  { key: "PHOTO_ACCESSORIES_NIKON", slug: "nikon-accessories", label: "Nikon", parentKey: "PHOTO_ACCESSORIES", theme: "nikon accessories", keywords: ["nikon motor drive", "nikon md", "nikon finder", "nikon speedlight", "nikon hood", "nikon meter", "nikon case"] },
  { key: "PHOTO_ACCESSORIES_CANON", slug: "canon-accessories", label: "Canon", parentKey: "PHOTO_ACCESSORIES", theme: "canon accessories", keywords: ["canon motor drive", "canon power winder", "canon speedlite", "canon finder", "canon hood", "canon booster", "canon meter"] },

  { key: "CLOTHING_WOMENS_DRESSES_SUITS", slug: "dresses-suits", label: "Dresses & Suits", parentKey: "CLOTHING_WOMENS", theme: "womens dresses suits", keywords: ["evening gown", "ball gown", "cocktail dress", "day dress", "tea dress", "wedding dress", "skirt suit", "chanel suit"] },
  { key: "CLOTHING_WOMENS_OUTERWEAR", slug: "womens-outerwear", label: "Outerwear", parentKey: "CLOTHING_WOMENS", theme: "womens outerwear", keywords: ["women's coat", "womens coat", "ladies coat", "ladies' coat", "opera coat", "evening coat", "swing coat", "fur stole", "women's jacket", "ladies jacket"] },
  { key: "CLOTHING_WOMENS_TOPS", slug: "womens-tops", label: "Tops", parentKey: "CLOTHING_WOMENS", theme: "womens tops", keywords: ["blouse", "blouses", "camisole", "women's sweater", "ladies sweater", "twinset", "twin set"] },
  { key: "CLOTHING_WOMENS_BOTTOMS", slug: "womens-bottoms", label: "Bottoms", parentKey: "CLOTHING_WOMENS", theme: "womens bottoms", keywords: ["pencil skirt", "circle skirt", "poodle skirt", "maxi skirt", "midi skirt", "palazzo pants", "culottes"] },

  { key: "CLOTHING_MENS_SUITS", slug: "mens-suits-tailoring", label: "Suits & Tailoring", parentKey: "CLOTHING_MENS", theme: "mens suits tailoring", keywords: ["three-piece suit", "three piece suit", "two-piece suit", "tuxedo", "dinner jacket", "morning coat", "tailcoat", "sport coat", "savile row", "bespoke suit"] },
  { key: "CLOTHING_MENS_OUTERWEAR", slug: "mens-outerwear", label: "Outerwear", parentKey: "CLOTHING_MENS", theme: "mens outerwear", keywords: ["men's coat", "mens coat", "men's jacket", "mens jacket", "overcoat", "topcoat", "pea coat", "peacoat", "trench coat", "flight jacket", "a-2 jacket", "motorcycle jacket", "chore coat"] },
  { key: "CLOTHING_MENS_TOPS", slug: "mens-tops", label: "Tops", parentKey: "CLOTHING_MENS", theme: "mens tops", keywords: ["men's shirt", "mens shirt", "men's sweater", "mens sweater", "flannel shirt", "camp shirt", "bowling shirt"] },
  { key: "CLOTHING_MENS_BOTTOMS", slug: "mens-bottoms", label: "Bottoms", parentKey: "CLOTHING_MENS", theme: "mens bottoms", keywords: ["men's trousers", "mens trousers", "men's pants", "mens pants", "chinos", "selvedge jeans", "selvage jeans", "work pants"] },

  { key: "BAGS_HANDBAGS", slug: "handbags", label: "Handbags", parentKey: "CLOTHING_BAGS_ACCESSORIES", theme: "handbags", keywords: ["handbag", "handbags", "evening bag", "kelly bag", "birkin", "minaudiere", "box bag", "lucite bag", "whiting & davis"] },
  { key: "BAGS_LUGGAGE", slug: "luggage-trunks", label: "Luggage & Trunks", parentKey: "CLOTHING_BAGS_ACCESSORIES", theme: "vintage luggage", keywords: ["suitcase", "suitcases", "steamer trunk", "travel trunk", "boot trunk", "metal trunk", "immigrant trunk", "side trunk"] },
  { key: "BAGS_BELTS", slug: "belts", label: "Belts", parentKey: "CLOTHING_BAGS_ACCESSORIES", theme: "belts", keywords: ["leather belt", "belt buckle", "concho belt", "western belt", "chain belt"] },
  { key: "BAGS_SCARVES", slug: "scarves", label: "Scarves", parentKey: "CLOTHING_BAGS_ACCESSORIES", theme: "scarves", keywords: ["silk scarf", "silk scarves", "hermes scarf", "hermès scarf", "pocket square"] },

  { key: "JEWELRY_COSTUME", slug: "costume-jewelry", label: "Costume", parentKey: "JEWELRY", theme: "costume jewelry", keywords: ["costume jewelry", "costume jewellery", "rhinestone", "rhinestones", "bakelite bangle", "miriam haskell", "trifari", "schiaparelli brooch", "eisenberg", "weiss brooch"] },
  { key: "JEWELRY_FINE", slug: "fine-jewelry", label: "Fine", parentKey: "JEWELRY", theme: "fine jewelry", keywords: ["fine jewelry", "fine jewellery", "diamond ring", "diamond brooch", "diamond necklace", "diamond earrings", "diamond bracelet", "platinum ring"], childAxis: "type" },
];

/** Nodes that were live before this script: given a theme, never created or deleted. */
export const EXISTING = new Set(["CLOTHING_WOMENS_DRESSES_SUITS"]);
/** Theme rows that predate this script and stay on undo. */
export const KEEP_THEMES = new Set(["vintage luggage"]);
/** Rings exists under Jewelry; nearly all of it is fine jewelry. */
export const MOVES = [{ key: "JEWELRY_RINGS", from: "JEWELRY", to: "JEWELRY_FINE" }];

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes, loadThemes } = await import("../src/lib/themes-db");
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);

  const existing = await prisma.category.findMany({ select: { key: true, slug: true, theme: true, parentKey: true, sortOrder: true } });
  const byKey = new Map(existing.map((c) => [c.key, c]));
  const slugs = new Set(existing.map((c) => c.slug));
  const claimed = new Map(existing.filter((c) => c.theme).map((c) => [c.theme!, c.key]));
  for (const p of ["PHOTOGRAPHY", "CAMERAS_LEICA", "CAMERAS_NIKON", "CAMERAS_CANON", "PHOTO_LENSES", "CLOTHING_WOMENS", "CLOTHING_MENS", "CLOTHING_BAGS_ACCESSORIES", "JEWELRY", ...EXISTING, ...MOVES.map((m) => m.key)])
    if (!byKey.has(p)) throw new Error(`${p} is missing`);

  const todo = NODES.filter((n) => !byKey.has(n.key));
  for (const n of todo) if (slugs.has(n.slug)) throw new Error(`slug ${n.slug} is taken`);
  for (const n of NODES) {
    const owner = claimed.get(n.theme);
    if (owner && owner !== n.key) throw new Error(`theme "${n.theme}" already belongs to ${owner}`);
  }
  const retheme = NODES.filter((n) => EXISTING.has(n.key) && byKey.get(n.key)!.theme !== n.theme);
  const moves = MOVES.filter((m) => byKey.get(m.key)!.parentKey === m.from);

  for (const n of NODES) {
    const state = !byKey.has(n.key) ? "create " : retheme.includes(n) ? "theme  " : "exists ";
    say(`${state} ${n.key} (${n.slug}) under ${n.parentKey}, theme "${n.theme}"`);
  }
  for (const m of moves) say(`move    ${m.key} from ${m.from} to ${m.to}`);
  if (!apply) {
    const themes = new Set((await prisma.theme.findMany({ select: { theme: true } })).map((t) => t.theme));
    say(`Theme rows to add: ${NODES.map((n) => n.theme).filter((t) => !themes.has(t)).join(", ")}`);
    return prisma.$disconnect();
  }

  const added = await addThemes(prisma, NODES.map((n) => ({ theme: n.theme, keywords: n.keywords })), "staff");
  say(`Theme rows added: ${added.join(", ") || "none"}`);

  await prisma.$transaction(async (tx) => {
    const log = (action: string, categoryKey: string, detail: object) =>
      tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail: { ...detail, batch: BATCH } } });
    const order = new Map<string, number>();
    const nextOrder = (parentKey: string) => {
      const n = (order.get(parentKey) ?? Math.max(0, ...existing.filter((c) => c.parentKey === parentKey).map((c) => c.sortOrder))) + 1;
      order.set(parentKey, n);
      return n;
    };
    for (const n of todo) {
      await tx.category.create({
        data: { key: n.key, slug: n.slug, label: n.label, parentKey: n.parentKey, theme: n.theme, blurb: n.blurb ?? "", childAxis: n.childAxis ?? null, sortOrder: nextOrder(n.parentKey), createdByName: ACTOR },
      });
      await log("CREATE", n.key, { label: n.label, slug: n.slug, parentKey: n.parentKey, theme: n.theme });
    }
    for (const n of retheme) {
      await tx.category.update({ where: { key: n.key }, data: { theme: n.theme } });
      await log("SET_THEME", n.key, { from: byKey.get(n.key)!.theme, to: n.theme });
    }
    for (const m of moves) {
      await tx.category.update({ where: { key: m.key }, data: { parentKey: m.to, sortOrder: nextOrder(m.to) } });
      await log("NEST", m.key, { from: m.from, to: m.to });
    }
  });
  await loadThemes(prisma, { fresh: true });
  say(`done: ${todo.length} created, ${retheme.length} themed, ${moves.length} moved`);
  await prisma.$disconnect();
}

if (process.argv[1]?.endsWith("photo-clothing-tree.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
