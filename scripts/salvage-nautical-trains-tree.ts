/**
 * One-off (2026-12-24): three new branches of the tree, nested under the
 * parent (or maker) they belong to, as Chris asked:
 *   Home & Design > Architectural Salvage (10 subs)
 *   Motoring > Boats & Nautical (exists; 7 subs added)
 *   Toys & Games > Trains, one sub per maker, era/gauge levels under Lionel
 *   and American Flyer, plus Accessories & Stations and Catalogs.
 * Rail gets the "railroadiana" theme so railroadiana finds route to it.
 * Nothing is moved out of Curiosities or anywhere else here; run
 * scripts/refile-themed.ts afterwards (dry run first) for that.
 *
 * Each new category has a Theme row (specific words that may match anywhere)
 * and child-only words in config/child-keywords.json (looser words such as
 * "door" or "postwar" that count only when choosing among siblings).
 *
 * Undo: scripts/salvage-nautical-trains-tree-undo.ts
 * Usage (from app/): node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/salvage-nautical-trains-tree.ts [--apply]
 */

export type Node = {
  key: string;
  slug: string;
  label: string;
  parentKey: string;
  theme: string;
  keywords: string[]; // global Theme keywords: specific enough to match anywhere
  blurb?: string;
  childAxis?: string;
};

// Order matters twice: it is the sort order among siblings, and the Theme
// order (first match wins), so specific themes come before general ones.
export const NODES: Node[] = [
  { key: "ARCH_SALVAGE", slug: "architectural-salvage", label: "Architectural Salvage", parentKey: "HOME_DECOR", theme: "architectural salvage", keywords: ["architectural salvage"], blurb: "Pieces of old buildings: doors, mantels, stained glass, ironwork, back bars, church fittings and garden stone.", childAxis: "part" },
  { key: "SALVAGE_DOORS_HARDWARE", slug: "doors-hardware", label: "Doors & Hardware", parentKey: "ARCH_SALVAGE", theme: "salvage doors hardware", keywords: ["antique door", "antique doors", "salvaged door", "door hardware", "door knocker", "doorknob set", "mortise lock", "rim lock"] },
  { key: "SALVAGE_MANTELS", slug: "mantels-fireplaces", label: "Mantels & Fireplaces", parentKey: "ARCH_SALVAGE", theme: "mantels fireplaces", keywords: ["fireplace mantel", "fireplace surround", "antique mantel", "mantelpiece", "overmantel", "fireback", "andirons"] },
  { key: "SALVAGE_GLASS", slug: "stained-glass-windows", label: "Stained Glass & Windows", parentKey: "ARCH_SALVAGE", theme: "stained glass windows", keywords: ["stained glass window", "stained glass windows", "leaded glass window", "leaded glass windows", "stained glass panel", "leaded glass panel", "transom window"] },
  { key: "SALVAGE_IRONWORK", slug: "ironwork-gates", label: "Ironwork & Gates", parentKey: "ARCH_SALVAGE", theme: "ironwork gates", keywords: ["wrought iron gate", "iron gate", "iron gates", "garden gate", "iron fence", "iron railing", "architectural ironwork"] },
  { key: "SALVAGE_LIGHTING", slug: "salvage-lighting", label: "Lighting", parentKey: "ARCH_SALVAGE", theme: "salvage lighting", keywords: ["gasolier", "street lamp", "streetlight", "lamp post", "schoolhouse light", "salvaged chandelier"] },
  { key: "SALVAGE_BACK_BARS", slug: "back-bars", label: "Back Bars", parentKey: "ARCH_SALVAGE", theme: "back bars", keywords: ["back bar", "backbar", "saloon bar", "front bar", "bar front"] },
  { key: "SALVAGE_CHURCH", slug: "church-ecclesiastical", label: "Church & Ecclesiastical", parentKey: "ARCH_SALVAGE", theme: "church ecclesiastical", keywords: ["ecclesiastical", "church pew", "church pews", "altar", "pulpit", "confessional", "baptismal font", "tabernacle"] },
  { key: "SALVAGE_STONE", slug: "terra-cotta-stone", label: "Terra Cotta & Stone", parentKey: "ARCH_SALVAGE", theme: "terra cotta stone", keywords: ["architectural terra cotta", "terra cotta panel", "carved stone", "stone finial", "limestone", "sandstone"] },
  { key: "SALVAGE_WEATHERVANES", slug: "weathervanes", label: "Weathervanes", parentKey: "ARCH_SALVAGE", theme: "weathervanes", keywords: ["weathervane", "weathervanes", "weather vane", "weather vanes", "lightning rod"] },
  { key: "SALVAGE_GARDEN", slug: "garden-pieces", label: "Garden Pieces", parentKey: "ARCH_SALVAGE", theme: "garden pieces", keywords: ["garden urn", "garden urns", "garden statue", "garden fountain", "birdbath", "bird bath", "sundial", "garden bench", "garden ornament"] },

  { key: "NAUTICAL_DIVING", slug: "diving", label: "Diving", parentKey: "NAUTICAL", theme: "diving", keywords: ["diving helmet", "dive helmet", "diver's helmet", "divers helmet", "aqualung", "scuba"] },
  { key: "NAUTICAL_TROPHIES", slug: "yachting-trophies", label: "Yachting Trophies", parentKey: "NAUTICAL", theme: "yachting trophies", keywords: ["yachting trophy", "yacht club trophy", "regatta trophy", "sailing trophy", "regatta"] },
  { key: "NAUTICAL_SHIP_MODELS", slug: "ship-models", label: "Ship Models", parentKey: "NAUTICAL", theme: "ship models", keywords: ["ship model", "ship models", "model ship", "boat model", "pond yacht", "pond boat", "half hull", "half-hull", "builder's model", "ship in a bottle"] },
  { key: "NAUTICAL_OCEAN_LINERS", slug: "ocean-liner-memorabilia", label: "Ocean Liner Memorabilia", parentKey: "NAUTICAL", theme: "ocean liners", keywords: ["ocean liner", "cunard", "white star line", "normandie", "queen mary", "ss united states", "french line", "holland america line", "matson line"] },
  { key: "NAUTICAL_OUTBOARDS", slug: "outboard-motors", label: "Outboard Motors", parentKey: "NAUTICAL", theme: "outboard motors", keywords: ["outboard motor", "outboard motors", "outboard", "evinrude", "elto", "kiekhaefer"] },
  { key: "NAUTICAL_FITTINGS", slug: "ship-fittings-lights", label: "Ship Fittings & Lights", parentKey: "NAUTICAL", theme: "ship fittings lights", keywords: ["porthole", "portholes", "ship's wheel", "ships wheel", "binnacle", "engine order telegraph", "ship's telegraph", "ship's bell", "masthead light", "anchor light", "ship's lantern", "running light"] },
  { key: "NAUTICAL_BOATS", slug: "boats", label: "Boats", parentKey: "NAUTICAL", theme: "boats", keywords: ["runabout", "runabouts", "chris-craft", "chris craft", "gar wood", "hacker-craft", "hacker craft", "wooden boat", "sailboat", "canoe"] },

  { key: "TRAINS", slug: "trains", label: "Trains", parentKey: "GAMES_TOYS", theme: "toy trains", keywords: ["toy train", "toy trains", "model train", "model trains", "train set", "tinplate train", "standard gauge", "o gauge", "s gauge"], blurb: "Toy and model trains by maker, with their stations, accessories and catalogs.", childAxis: "maker" },
  { key: "TRAINS_LIONEL", slug: "lionel", label: "Lionel", parentKey: "TRAINS", theme: "lionel", keywords: ["lionel train", "lionel trains", "lionel locomotive"], childAxis: "era" },
  { key: "TRAINS_AMERICAN_FLYER", slug: "american-flyer", label: "American Flyer", parentKey: "TRAINS", theme: "american flyer", keywords: ["american flyer"], childAxis: "era" },
  { key: "TRAINS_IVES", slug: "ives", label: "Ives", parentKey: "TRAINS", theme: "ives trains", keywords: ["ives train", "ives trains", "ives locomotive"] },
  { key: "TRAINS_MARKLIN", slug: "marklin", label: "Märklin", parentKey: "TRAINS", theme: "marklin", keywords: ["märklin", "marklin", "maerklin"] },
  { key: "TRAINS_BING", slug: "bing", label: "Bing", parentKey: "TRAINS", theme: "bing trains", keywords: ["bing train", "bing locomotive", "gebrüder bing", "gebruder bing"] },
  { key: "TRAINS_HORNBY", slug: "hornby", label: "Hornby", parentKey: "TRAINS", theme: "hornby", keywords: ["hornby"] },
  { key: "TRAINS_BASSETT_LOWKE", slug: "bassett-lowke", label: "Bassett-Lowke", parentKey: "TRAINS", theme: "bassett-lowke", keywords: ["bassett-lowke", "bassett lowke"] },
  { key: "TRAINS_JEP", slug: "jep", label: "JEP", parentKey: "TRAINS", theme: "jep trains", keywords: ["jep train", "jouets de paris"] },
  { key: "TRAINS_MARX", slug: "marx-trains", label: "Marx", parentKey: "TRAINS", theme: "marx trains", keywords: ["marx train", "marx trains", "marx locomotive"] },
  { key: "TRAINS_ACCESSORIES", slug: "train-accessories-stations", label: "Accessories & Stations", parentKey: "TRAINS", theme: "train accessories", keywords: ["train station", "toy train station", "train accessories", "train transformer", "crossing gate"] },
  { key: "TRAINS_CATALOGS", slug: "train-catalogs", label: "Catalogs", parentKey: "TRAINS", theme: "train catalogs", keywords: ["train catalog", "train catalogue", "lionel catalog", "american flyer catalog"] },

  { key: "TRAINS_LIONEL_PREWAR_STANDARD", slug: "lionel-prewar-standard", label: "Prewar Standard Gauge", parentKey: "TRAINS_LIONEL", theme: "lionel prewar standard", keywords: ["lionel standard gauge"] },
  { key: "TRAINS_LIONEL_PREWAR_O", slug: "lionel-prewar-o", label: "Prewar O Gauge", parentKey: "TRAINS_LIONEL", theme: "lionel prewar o", keywords: ["lionel prewar", "prewar lionel"] },
  { key: "TRAINS_LIONEL_POSTWAR_O", slug: "lionel-postwar-o", label: "Postwar O Gauge", parentKey: "TRAINS_LIONEL", theme: "lionel postwar o", keywords: ["lionel postwar", "postwar lionel"] },
  { key: "TRAINS_AF_PREWAR_STANDARD", slug: "american-flyer-prewar-standard", label: "Prewar Standard Gauge", parentKey: "TRAINS_AMERICAN_FLYER", theme: "american flyer prewar standard", keywords: ["american flyer wide gauge", "american flyer standard gauge"] },
  { key: "TRAINS_AF_PREWAR_O", slug: "american-flyer-prewar-o", label: "Prewar O Gauge", parentKey: "TRAINS_AMERICAN_FLYER", theme: "american flyer prewar o", keywords: ["american flyer prewar", "prewar american flyer"] },
  { key: "TRAINS_AF_S_GAUGE", slug: "american-flyer-s-gauge", label: "S Gauge", parentKey: "TRAINS_AMERICAN_FLYER", theme: "american flyer s gauge", keywords: ["american flyer s gauge", "gilbert american flyer"] },
];

/** Rail had no theme; railroadiana finds should land there. */
export const RAIL = { key: "TRANSPORTATION_RAILROADIANA", theme: "railroadiana", keywords: ["railroadiana", "railroad lantern", "railroad lanterns", "dining car china", "switch key", "railroad lock", "conductor's cap", "railway lamp"] };

export const ACTOR = "NotNew Staff";

async function main() {
  const apply = process.argv.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const { addThemes, loadThemes } = await import("../src/lib/themes-db");
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);

  const existing = await prisma.category.findMany({ select: { key: true, slug: true, theme: true } });
  const keys = new Set(existing.map((c) => c.key));
  const slugs = new Set(existing.map((c) => c.slug));
  const claimed = new Map(existing.filter((c) => c.theme).map((c) => [c.theme!, c.key]));
  for (const p of ["HOME_DECOR", "NAUTICAL", "GAMES_TOYS", RAIL.key]) if (!keys.has(p)) throw new Error(`parent ${p} is missing`);

  const todo = NODES.filter((n) => !keys.has(n.key));
  for (const n of todo) {
    if (slugs.has(n.slug)) throw new Error(`slug ${n.slug} is taken`);
    const owner = claimed.get(n.theme);
    if (owner && owner !== n.key) throw new Error(`theme "${n.theme}" already belongs to ${owner}`);
  }
  const railTheme = existing.find((c) => c.key === RAIL.key)?.theme;
  const tagRail = !railTheme && !claimed.has(RAIL.theme);

  for (const n of NODES) say(`${keys.has(n.key) ? "exists " : "create "} ${n.key} (${n.slug}) under ${n.parentKey}, theme "${n.theme}"`);
  if (tagRail) say(`theme ${RAIL.key} as "${RAIL.theme}"`);
  if (!apply) {
    const themes = new Set((await prisma.theme.findMany({ select: { theme: true } })).map((t) => t.theme));
    say(`Theme rows to add: ${[...NODES.map((n) => n.theme), RAIL.theme].filter((t) => !themes.has(t)).join(", ")}`);
    return prisma.$disconnect();
  }

  const added = await addThemes(prisma, [...NODES.map((n) => ({ theme: n.theme, keywords: n.keywords })), { theme: RAIL.theme, keywords: RAIL.keywords }], "staff");
  say(`Theme rows added: ${added.join(", ") || "none"}`);

  await prisma.$transaction(async (tx) => {
    const log = (action: string, categoryKey: string, detail: object) => tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail } });
    const order = new Map<string, number>();
    for (const n of todo) {
      const sortOrder = (order.get(n.parentKey) ?? 0) + 1;
      order.set(n.parentKey, sortOrder);
      await tx.category.create({
        data: { key: n.key, slug: n.slug, label: n.label, parentKey: n.parentKey, theme: n.theme, blurb: n.blurb ?? "", childAxis: n.childAxis ?? null, sortOrder, createdByName: ACTOR },
      });
      await log("CREATE", n.key, { label: n.label, slug: n.slug, parentKey: n.parentKey, theme: n.theme, batch: "salvage-nautical-trains-2026-12-24" });
    }
    if (tagRail) {
      await tx.category.update({ where: { key: RAIL.key }, data: { theme: RAIL.theme } });
      await log("THEME", RAIL.key, { from: null, to: RAIL.theme, batch: "salvage-nautical-trains-2026-12-24" });
    }
  });
  await loadThemes(prisma, { fresh: true });
  say(`done: ${todo.length} categories created${tagRail ? ", Rail themed" : ""}`);
  await prisma.$disconnect();
}

if (process.argv[1]?.endsWith("salvage-nautical-trains-tree.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
