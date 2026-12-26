/**
 * The approved category pass (docs/category-pass/tree.txt, 2026-12-26).
 *
 * Adds the "N" categories, makes three renames (each old address gets a
 * CategoryRedirect), and re-files finds into the new homes by deterministic
 * title-word rules. It never deletes, merges or rolls up a category and never
 * folds a 4th-level category into chips: the tree's "folds in" and "moves up"
 * notes (Tape & Reel, Music Memorabilia, Outerwear, Dresses & Suits ...) are
 * deliberately NOT carried out, because Chris said no roll-ups.
 *
 * Rules of the road:
 *  - a find moves only when exactly one rule target matches its title (the
 *    highest-weight matches decide; a tie between different targets leaves it),
 *  - a rule only looks at finds sitting directly in its `from` categories, so a
 *    find already in a sub is never touched, and the move stays inside the
 *    find's family unless the rule is a `misfile` (a wrong-family fix the tree
 *    lists: trains, Native American items, watch ads, Curiosities, kimono),
 *  - nothing is ever nested under Curiosities,
 *  - every move writes a FindMove row (batch) and an undo file.
 *
 * Stages: `misfile` (renames + wrong-family fixes), then one per family key
 * (ART, BOOKS_PAPER, ...), or `all`. Dry run unless --apply.
 *
 * Usage (from app/):
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/apply-category-pass.ts [--stage misfile|FAMILYKEY|all] [--samples N] [--apply]
 *   node ../deploy/with-env.mjs . ../tools/node_modules/.bin/tsx scripts/apply-category-pass.ts --undo docs/category-pass/undo-....json [--apply]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const ACTOR = "NotNew Staff";

export type Cat = { key: string; label: string; parentKey: string; slug?: string; blurb?: string };
export type Rule = {
  id: string; // shown in FindMove.rule
  to: string; // category key
  from: string[]; // categories whose own finds are looked at
  any: string[]; // regex sources, matched on whole words in the title
  none?: string[];
  weight?: number; // higher wins a tie between targets
  misfile?: boolean;
  expect?: number; // the tree's number, for the dry-run check
};

const snake = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
const keyOf = (parent: string, label: string) => `${parent}_${snake(label)}`;

export const CATS: Cat[] = [];
export const RULES: Rule[] = [];

/** A new category plus the rule that fills it from `from` (default: its parent's own finds). */
function N(parent: string, label: string, any: string[], o: { from?: string[]; expect?: number; none?: string[]; weight?: number; slug?: string; key?: string; blurb?: string } = {}) {
  const key = o.key ?? keyOf(parent, label);
  CATS.push({ key, label, parentKey: parent, slug: o.slug, blurb: o.blurb });
  if (any.length) RULES.push({ id: `pass: ${label} (${parent})`, to: key, from: o.from ?? [parent], any, none: o.none, weight: o.weight, expect: o.expect });
  return key;
}
/** A new category with no rule (waits for finds). */
const C = (parent: string, label: string, o: { slug?: string; blurb?: string } = {}) => N(parent, label, [], o);
/** A wrong-family fix: finds in `from` that belong in an existing or new category. */
function M(id: string, to: string, from: string[], any: string[], o: { none?: string[]; expect?: number; weight?: number } = {}) {
  RULES.push({ id: `misfile: ${id}`, to, from, any, none: o.none, weight: o.weight, expect: o.expect, misfile: true });
}

// ---- Art & Posters
N("ART_PAINTINGS", "Portraits", ["portraits?"], { expect: 18 });
N("ART_PAINTINGS", "Landscapes & Seascapes", ["landscapes?", "seascapes?"], { expect: 13 });
N("ART_PAINTINGS", "Abstract", ["abstract"], { expect: 17 });
N("ART_SCULPTURE", "Bronze", ["bronze"], { expect: 59 });
N("ART_SCULPTURE", "Wood Carvings", ["carved", "wood(?:en)? carvings?", "carvings?"], { expect: 44 });
N("ART_SCULPTURE", "Busts & Figures", ["busts?", "statues?", "figures?", "figurines?"], { expect: 15 });
N("ART_PRINTS", "Lithographs", ["lithographs?", "lithography", "litografi\\w*"], { expect: 66 });
N("ART_PRINTS", "Engravings & Etchings", ["engravings?", "etchings?", "radering\\w*"], { expect: 40 });
const BOTANICAL = N("ART_PRINTS", "Botanical & Natural History Prints", ["botanical", "natural history prints?"], { expect: 16, weight: 1 });
N("ART_PRINTS", "Crate Labels", ["crate labels?", "caddy"], { expect: 14, weight: 1 });
N("TRIBAL_ART", "Masks & Carvings", ["masks?", "carved", "carvings?"], { expect: 29 });
const NATIVE = N("TRIBAL_ART", "Native American Art", [], { slug: "native-american-art" });
const NATIVE_WORDS = ["native american", "navajo", "hopi", "zuni", "pueblo", "kachina", "totems?", "turquoise", "baskets?", "squash blossom", "southwest(?:ern)?"];
M("Native American items out of Sports", NATIVE, ["SPORTS"], NATIVE_WORDS, { weight: 2, expect: 100 });
M("Native American items in Folk & Outsider Art", NATIVE, ["TRIBAL_ART"], NATIVE_WORDS, { weight: 2 });
N("POSTERS", "Circus & Theatre", ["circus", "cirque"], { expect: 23 });
M("war posters into War & Political", "POSTERS_PROPAGANDA_POLITICAL", ["POSTERS"], ["wwii", "ww2", "wwi", "ww1", "world war (?:i|ii|one|two|1|2)", "war", "navy", "naval", "propaganda"], { expect: 140 });
M("kimono and obi out of Art", "CLOTHING_FASHION_KIMONO_OBI", ["ART", "ART_PAINTINGS"], ["kimonos?", "obi"], { expect: 25 });
M("Warwick Goble egg prints out of Books", BOTANICAL, ["BOOKS_PAPER"], ["goble"], { expect: 16 });

// ---- Books, Maps & Comics
N("BOOKS_PAPER_EPHEMERA", "Autographs & Signed Photos", ["signed", "autographs?", "autographed", "signatures?"], { from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 186 });
N("BOOKS_PAPER_EPHEMERA", "Advertisements & Cards", ["advertisements?", "adverts?", "trade cards?", "cards?", "postcards?"], { from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 64 });
N("BOOKS_PAPER_EPHEMERA", "Letters & Documents", ["letters?", "documents?", "manuscripts?"], { from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 16 });
N("MAPS_GLOBES", "City Plans & Street Maps", ["goad", "city plans?", "street plans?", "street maps?", "fire insurance"], { from: ["MAPS_GLOBES", "BOOKS_PAPER"], expect: 60 });
N("MAPS_GLOBES", "Views & Plates", ["david roberts", "holy land", "nubia", "roberts"], { from: ["MAPS_GLOBES", "BOOKS_PAPER"], expect: 60 });
N("RARE_BOOKS", "First Editions", ["first editions?", "1st editions?"], { from: ["RARE_BOOKS", "BOOKS_PAPER"], expect: 81 });
N("RARE_BOOKS", "Signed & Inscribed", ["signed", "inscribed", "inscriptions?"], { from: ["RARE_BOOKS", "BOOKS_PAPER"], expect: 40 });

// ---- Clothing & Jewelry (garment types sit beside Women's / Men's / Unisex; nothing moves out of them but their own loose finds)
N("CLOTHING_FASHION", "Jackets & Coats", ["jackets?", "coats?", "sukajan", "parkas?", "blazers?"], { none: ["coat (?:racks?|stands?|hooks?|trees?)", "hat (?:and|&)? ?coat", "coat (?:and|&) hat", "umbrella stand", "hall stand", "hall tree"], from: ["CLOTHING_FASHION", "CLOTHING_MENS", "CLOTHING_WOMENS", "CLOTHING_UNISEX"], expect: 135 });
N("CLOTHING_FASHION", "Kimono & Obi", [], { slug: "kimono-obi" });
N("CLOTHING_BAGS_ACCESSORIES", "Louis Vuitton", ["louis vuitton", "vuitton"], { expect: 42 });
N("CLOTHING_BAGS_ACCESSORIES", "Chanel", ["chanel"], { expect: 25 });
N("CLOTHING_BAGS_ACCESSORIES", "Hermès", ["hermes", "birkin", "kelly (?:bag|handbag|wallet)"], { expect: 25, slug: "hermes" });
N("JEWELRY", "Brooches", ["brooch(?:es)?"], { expect: 40 });
N("JEWELRY", "Earrings", ["earrings?", "ear clips?"], { expect: 38 });
N("JEWELRY", "Necklaces & Pendants", ["necklaces?", "pendants?", "lockets?"], { expect: 37 });

// ---- Collectibles
N("FILM_TV", "Storyboards & Production Art", ["storyboards?", "concept art", "production art", "production cels?"], { expect: 25 });
N("NATURAL_HISTORY", "Fossils & Meteorites", ["fossils?", "meteorites?", "mammoth", "trilobites?", "ammonites?", "tooth", "teeth"], { expect: 55 });
N("SHAVING", "Safety Razors", ["safety razors?"], { expect: 51 });
N("SHAVING", "Straight Razors", ["straight razors?", "cut ?throat razors?"], { expect: 22 });
M("tiki mugs out of Curiosities", "TIKI", ["CURIOSITIES"], ["tiki"], { expect: 20 });
M("Hawaiian shirts out of Curiosities", "CLOTHING_MENS", ["CURIOSITIES"], ["(?:hawaiian|aloha) shirts?"], { expect: 20 });
M("Nike sneakers out of Curiosities", "CLOTHING_FOOTWEAR_SNEAKERS", ["CURIOSITIES"], ["nike"], { none: ["shirts?", "tees?", "t-shirts?", "hoodies?"], expect: 31 });
M("doors out of Curiosities", "SALVAGE_DOORS_HARDWARE", ["CURIOSITIES"], ["doors?", "doorknobs?", "door knockers?"], { expect: 20 });
M("lamps out of Curiosities", "SALVAGE_LIGHTING", ["CURIOSITIES"], ["street lamps?", "lamp posts?", "gas lamps?", "lamps?"], { expect: 20 });
M("watch advertisements out of Wristwatches", "ADVERTISING_WATCHES", ["WATCHES"], ["advertisements?", "print ads?"], { expect: 66 });

// ---- Electronics
N("MUSIC_HIFI", "Amplifiers & Receivers", ["amplifiers?", "amps?", "receivers?"], { expect: 210 });
N("MUSIC_HIFI", "Turntables", ["turntables?", "record players?"], { expect: 57 });
N("MUSIC_HIFI", "Tuners", ["tuners?"], { expect: 54 });
N("MUSIC_HIFI", "Cassette & Reel-to-Reel Decks", ["cassette", "reel(?:[- ]to[- ]reel)?", "tape decks?", "decks?"], { expect: 140 });
N("MUSIC_HIFI", "Speakers", ["speakers?", "loudspeakers?"], { expect: 46 });
const PHONES = N("ELECTRONICS", "Telephones", ["telephones?", "western electric"], { from: ["ELECTRONICS"] });
M("telephones out of Curiosities", PHONES, ["CURIOSITIES"], ["telephones?", "western electric", "rotary phones?", "payphones?"], { expect: 60 });

// ---- Home & Design
N("DESIGN_TABLEWARE_BARWARE", "Cocktail Shakers", ["cocktail shakers?", "shakers?"], { expect: 56 });
N("DESIGN_TABLEWARE_BARWARE", "Decanters", ["decanters?"], { expect: 31 });
N("DESIGN_TABLEWARE_BARWARE", "Ice Buckets", ["ice buckets?", "champagne buckets?"], { expect: 24 });
N("DESIGN_TABLEWARE_BARWARE", "Barware Glasses", ["glasses", "tumblers?", "coupes?"], { expect: 48 });
N("CERAMICS", "Stent", ["stent"], { expect: 113, weight: 1 });
N("CERAMICS", "Vases", ["vases?"], { expect: 191, slug: "ceramics-vases" });
N("CERAMICS", "Bowls & Tea Bowls", ["bowls?", "tea bowls?", "chawan", "matcha"], { expect: 127 });
N("CERAMICS", "Stoneware", ["stoneware"], { expect: 45 });
N("CERAMICS", "Plates & Tableware", ["plates?", "tableware", "dinnerware"], { expect: 29 });
N("HOME_DECOR_DECORATIVE_OBJECTS", "Mirrors", ["mirrors?"], { expect: 111 });
N("HOME_DECOR_DECORATIVE_OBJECTS", "Planters", ["planters?"], { expect: 24 });
N("HOME_DECOR_DECORATIVE_OBJECTS", "Baskets", ["baskets?"], { expect: 22 });
N("HOME_DECOR_DECORATIVE_OBJECTS", "Trays", ["trays?"], { expect: 16 });
N("DESIGN_GLASS", "Drinking Glasses", ["glasses", "tumblers?", "goblets?", "highballs?", "stemware", "culver", "briard"], { expect: 244 });
N("DESIGN_GLASS", "Vases", ["vases?"], { expect: 64, slug: "glass-vases" });
N("DESIGN_GLASS", "Bowls & Dishes", ["bowls?", "dishes"], { expect: 31 });
N("HOME_DECOR_KITCHENALIA", "Cast Iron Cookware", ["cast iron", "skillets?", "griswold", "wagner"], { expect: 150 });
N("LIGHTING", "Wall Lights & Sconces", ["wall lights?", "wall lamps?", "sconces?"], { expect: 230 });
N("LIGHTING", "Lanterns", ["lanterns?"], { expect: 66, slug: "lighting-lanterns" });

// ---- Militaria
N("MILITARIA", "Japanese Swords", ["swords?", "katana", "samurai", "wakizashi", "tanto", "nihonto"], { expect: 270 });
N("MILITARIA", "Tsuba & Sword Fittings", ["tsuba", "kozuka", "menuki", "fuchi", "kashira"], { expect: 140, weight: 1 });

// ---- Motoring (renamed Motoring & Transportation below)
N("TRANSPORTATION_AVIATION_AIRLINES", "Badges & Wings", ["badges?", "wings?"], { expect: 53 });
N("TRANSPORTATION_AVIATION_AIRLINES", "Propellers", ["propellers?"], { expect: 25 });
N("TRANSPORTATION_AVIATION_AIRLINES", "Manuals & Literature", ["manuals?", "handbooks?"], { expect: 18 });
N("NAUTICAL", "Flags & Signals", ["flags?", "pennants?", "international code", "burgees?"], { expect: 34 });
N("NAUTICAL", "Navigation Instruments", ["binnacles?", "telegraphs?", "sextants?"], { expect: 22 });
N("CARS", "Porsche", ["porsche"], { expect: 128 });
N("CARS", "Ford", ["ford"], { expect: 23 });
N("CARS", "Chevrolet", ["chevrolet", "chevy"], { expect: 16 });
N("MOTORCYCLES", "Vespa", ["vespa"], { expect: 102 });
N("MOTORCYCLES", "Lambretta", ["lambretta"], { expect: 48 });
N("MOTORCYCLES", "Triumph", ["triumph"], { expect: 37 });
N("MOTORCYCLES", "BSA", ["bsa"], { expect: 34 });
N("MOTORCYCLES", "Harley-Davidson", ["harley[- ]davidson"], { expect: 29 });
N("MOTORCYCLES", "Honda", ["honda"], { expect: 28 });
N("MOTORCYCLES", "Norton", ["norton"], { expect: 24 });
N("MOTORCYCLES", "Helmets & Gear", ["helmets?", "goggles?", "gauntlets?"], { expect: 33, slug: "motorcycle-helmets-gear" });
N("PETROLIANA", "Oil Cans", ["oil cans?"], { expect: 61 });
N("PETROLIANA", "Signs", ["signs?"], { expect: 76, slug: "petroliana-signs" });
N("PETROLIANA", "Badges", ["badges?"], { expect: 25, slug: "petroliana-badges" });
N("TRANSPORTATION_RAILROADIANA", "Railway Badges", ["badges?"], { expect: 51 });
N("TRANSPORTATION_RAILROADIANA", "Lanterns", ["lanterns?"], { expect: 17, slug: "rail-lanterns" });
N("TRANSPORTATION_RAILROADIANA", "Signs", ["signs?"], { expect: 16, slug: "rail-signs" });

// ---- Musical Instruments
N("GUITARS", "Gretsch", ["gretsch"], { expect: 32 });
N("GUITARS", "Danelectro", ["danelectro"], { expect: 16 });
N("GUITARS", "Wandré", ["wandre"], { expect: 16, slug: "wandre" });

// ---- Photography (makers nest under type; models such as Rolleiflex are chips)
N("CAMERAS", "Hasselblad", ["hasselblad"], { expect: 36 });
N("CAMERAS", "Olympus", ["olympus"], { expect: 26 });
N("CAMERAS", "Mamiya", ["mamiya"], { expect: 22 });
N("CAMERAS", "Rollei", ["rollei", "rolleiflex", "rolleicord"], { expect: 21 });
N("CAMERAS", "Contax", ["contax"], { expect: 20 });
N("CAMERAS", "Pentax", ["pentax"], { expect: 17 });
N("PHOTO_LENSES", "Leica", ["leica", "summicron", "summilux", "elmarit", "elmar", "summaron", "noctilux", "hektor"], { expect: 429, slug: "lenses-leica" });
N("PHOTO_LENSES", "Nikon", ["nikon", "nikkor"], { expect: 99, slug: "lenses-nikon" });
N("PHOTO_LENSES", "Canon", ["canon"], { expect: 41, slug: "lenses-canon" });

// ---- Science & Technology
N("SCIENTIFIC_INSTRUMENTS", "Microscopes", ["microscopes?"], { expect: 35 });
N("SCIENTIFIC_INSTRUMENTS", "Telescopes", ["telescopes?"], { expect: 16 });
N("SCIENTIFIC_INSTRUMENTS", "Scales & Balances", ["scales?", "balances?"], { expect: 16 });
N("SPACE", "Signed & Flown Items", ["signed", "flown", "autographed"], { expect: 55 });

// ---- Sports
N("SPORTS_FISHING", "Fishing Lures", ["lures?"], { expect: 86 });
const DECOYS = N("SPORTS_FISHING", "Decoys & Game Calls", ["decoys?", "duck calls?", "game calls?", "goose calls?"], { expect: 55 });
M("duck decoys and calls out of Curiosities", DECOYS, ["CURIOSITIES"], ["decoys?", "duck calls?", "game calls?", "goose calls?"], { expect: 50 });
N("SPORTS_FISHING", "Reels", ["reels?"], { expect: 49 });
N("SPORTS_CYCLING", "Components & Parts", ["brakes?", "tires?", "tyres?", "levers?", "shimano", "derailleurs?", "cranksets?", "pedals?", "saddles?", "handlebars?", "hubs?", "wheels?", "rims?", "cranks?", "chainrings?", "seatposts?", "forks?", "framesets?"], { expect: 80 });
N("AUTOMOTIVE_MOTORSPORT", "Signed Items", ["signed", "autographed", "autographs?"], { expect: 127 });
N("AUTOMOTIVE_MOTORSPORT", "Helmets & Race-Worn", ["helmets?", "gloves?", "race suits?", "race[- ]worn", "overalls?"], { expect: 100 });

// ---- Tools & Garage (Hand Tools holds only Wrenches for now: Sockets, Ratchets and Pliers wait until they grow)
N("TOOLS_WOODWORKING", "Scrapers & Spokeshaves", ["scrapers?", "spokeshaves?", "shaves?", "drawknives?"], { expect: 54 });
N("TOOLS_WOODWORKING", "Moulding Planes & Cutters", ["mou?lders?", "mou?lding planes?", "cutters?"], { expect: 39 });
N("TOOLS_WOODWORKING", "Hammers", ["hammers?"], { expect: 21 });
N("TOOLS_MEASURING", "Levels", ["levels?"], { expect: 130 });
N("TOOLS_MEASURING", "Rules", ["rules?", "rulers?"], { expect: 91 });
N("TOOLS_MEASURING", "Squares & Bevels", ["squares?", "bevels?"], { expect: 127 });
N("TOOLS_MEASURING", "Gauges", ["gauges?", "gages?"], { expect: 64 });
N("TOOLS_CHESTS", "Machinist Chests", ["machinists?", "tool chests?", "(?:top|roll(?:ing)?|side|base|mechanic'?s) (?:tool )?(?:chests?|cabinets?)", "gerstner", "snap-on", "kennedy (?:machinist|tool|chest|box)", "craftsman"], { none: ["chair", "armchair", "blueprints?", "sofa"], expect: 213 });
const HAND = C("GARAGE_TOOLS", "Hand Tools");
N(HAND, "Wrenches", ["wrenches", "wrench", "spanners?"], { from: ["GARAGE_TOOLS"], expect: 75 });

// ---- Toys & Games (the trains leave Die-cast & Models for Trains, to the maker where the title names one)
const TRAIN_MAKERS: [string, string[]][] = [
  ["TRAINS_LIONEL", ["lionel"]],
  ["TRAINS_AMERICAN_FLYER", ["american flyer"]],
  ["TRAINS_MARX", ["marx"]],
  ["TRAINS_MARKLIN", ["marklin", "maerklin"]],
  ["TRAINS_HORNBY", ["hornby"]],
  ["TRAINS_IVES", ["ives"]],
  ["TRAINS_BING", ["bing"]],
  ["TRAINS_JEP", ["jep"]],
  ["TRAINS_BASSETT_LOWKE", ["bassett[- ]lowke"]],
];
for (const [to, any] of TRAIN_MAKERS) M(`${to} trains out of Die-cast & Models`, to, ["GAMES_TOYS_DIECAST_MODEL_VEHICLES"], any, { weight: 2 });
M("other trains out of Die-cast & Models", "TRAINS", ["GAMES_TOYS_DIECAST_MODEL_VEHICLES"], ["trains?", "locomotives?", "railway", "railroad", "o gauge", "ho gauge", "tenders?", "rolling stock", "boxcars?", "cabooses?", "freight cars?", "passenger cars?", "gauge", "live steam", "steam engines?", "mth", "accucraft", "kit built", "tinplate"], { weight: 1 });
N("TOYS_TIN_WINDUP", "Robots & Space Toys", ["robots?", "space", "rockets?", "astronauts?", "spaceships?"], { from: ["TOYS_TIN_WINDUP", "GAMES_TOYS"], expect: 53 });
N("TOYS_TIN_WINDUP", "Battery-Operated", ["battery[- ]operated"], { expect: 51 });
N("TOYS_TIN_WINDUP", "Friction & Clockwork", ["friction", "clockwork"], { expect: 28 });
N("ARCADE_PINBALL", "Pinball Machines", ["pinball", "pin ball", "flippers?"], { from: ["ARCADE_PINBALL", "GAMES_TOYS"], expect: 63 });
N("ARCADE_PINBALL", "Arcade Machines", ["arcade", "coin[- ]op(?:erated)?"], { expect: 35 });
N("VIDEO_GAMES", "Nintendo", ["nintendo", "nes", "snes", "gamecube", "game ?boy", "n64", "famicom"], { from: ["VIDEO_GAMES", "GAMES_TOYS"], expect: 83 });
N("VIDEO_GAMES", "PlayStation", ["playstation", "ps[1-5]", "psp", "psx"], { expect: 34 });

// the kimono rule above targets this key; it is created in the Clothing family
CATS.find((c) => c.key === keyOf("CLOTHING_FASHION", "Kimono & Obi")) ?? CATS.push({ key: "CLOTHING_FASHION_KIMONO_OBI", label: "Kimono & Obi", parentKey: "CLOTHING_FASHION" });

export const RENAMES: { key: string; label: string; slug: string }[] = [
  { key: "AUTOMOTIVE", label: "Motoring & Transportation", slug: "motoring-transportation" },
  { key: "POSTERS_PROPAGANDA_POLITICAL", label: "War & Political", slug: "war-political" },
  { key: "FILM_TV", label: "Entertainment Memorabilia", slug: "entertainment-memorabilia" },
];

/** Rolleiflex is a model chip of the Rollei category (Chris). */
export const CHIPS = [{ categoryKey: keyOf("CAMERAS", "Rollei"), slug: "rolleiflex", label: "Rolleiflex", keywords: ["rolleiflex"] }];

const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const compile = (src: string) => new RegExp(`(?<![a-z0-9])(?:${src})(?![a-z0-9])`, "i");
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Live = { key: string; slug: string; label: string; parentKey: string | null; sortOrder: number };

async function main() {
  const args = process.argv.slice(2);
  const arg = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const apply = args.includes("--apply");
  const { prisma } = await import("../src/lib/prisma");
  const say = (s = "") => console.log(s);

  const undoFile = arg("--undo");
  if (undoFile) return undo(prisma, undoFile, apply);

  const stage = arg("--stage") ?? "all";
  const samples = Number(arg("--samples") ?? 0);
  const live = await prisma.category.findMany({ select: { key: true, slug: true, label: true, parentKey: true, sortOrder: true } });
  const byKey = new Map<string, Live>(live.map((c) => [c.key, c]));
  const specByKey = new Map(CATS.map((c) => [c.key, c]));
  const parentOf = (k: string) => byKey.get(k)?.parentKey ?? specByKey.get(k)?.parentKey ?? null;
  const familyOf = (k: string): string => {
    let cur = k;
    for (let i = 0; i < 6; i++) {
      const p = parentOf(cur);
      if (!p) return cur;
      cur = p;
    }
    throw new Error(`cycle at ${k}`);
  };
  const depthOf = (k: string): number => (parentOf(k) ? 1 + depthOf(parentOf(k)!) : 0);

  // sanity: every parent exists, depth stays within 3 levels, keys do not clash with other labels
  for (const c of CATS) {
    if (!byKey.has(c.parentKey) && !specByKey.has(c.parentKey)) throw new Error(`parent ${c.parentKey} of ${c.key} is missing`);
    if (depthOf(c.key) > 2) throw new Error(`${c.key} would be deeper than 3 levels`);
    const e = byKey.get(c.key);
    if (e && (e.label !== c.label || e.parentKey !== c.parentKey)) throw new Error(`${c.key} exists as "${e.label}" under ${e.parentKey}`);
  }
  for (const r of RULES) {
    if (!byKey.has(r.to) && !specByKey.has(r.to)) throw new Error(`rule "${r.id}" targets missing ${r.to}`);
    for (const f of r.from) if (!byKey.has(f)) throw new Error(`rule "${r.id}" reads missing ${f}`);
    if (!r.misfile && r.from.some((f) => familyOf(f) !== familyOf(r.to))) throw new Error(`rule "${r.id}" leaves its family but is not a misfile`);
    if (familyOf(r.to) === "COLLECTIBLES" && depthOf(r.to) >= 2 && parentOf(r.to) === "CURIOSITIES") throw new Error("nothing nests under Curiosities");
  }
  for (const c of CATS) if (parentOf(c.key) === "CURIOSITIES") throw new Error("nothing nests under Curiosities");

  // which rules and categories this stage covers
  const inStage = (r: Rule) => (stage === "all" ? true : stage === "misfile" ? !!r.misfile : !r.misfile && familyOf(r.to) === stage);
  const rules = RULES.filter(inStage);
  const stageCats = new Set<string>(rules.map((r) => r.to));
  if (stage !== "misfile") for (const c of CATS) if (stage === "all" || familyOf(c.key) === stage) stageCats.add(c.key);
  for (const k of [...stageCats]) {
    let p = parentOf(k);
    while (p && specByKey.has(p)) {
      stageCats.add(p);
      p = parentOf(p);
    }
  }
  const toCreate = CATS.filter((c) => stageCats.has(c.key) && !byKey.has(c.key)).sort((a, b) => depthOf(a.key) - depthOf(b.key));
  const takenSlugs = new Set(live.map((c) => c.slug));
  const renames = stage === "misfile" || stage === "all" ? RENAMES.filter((r) => byKey.get(r.key)?.label !== r.label) : [];
  for (const r of renames) if (takenSlugs.has(r.slug)) throw new Error(`slug ${r.slug} is taken`);
  const slugFor = new Map<string, string>();
  for (const c of toCreate) {
    let s = c.slug ?? slugify(c.label);
    if (takenSlugs.has(s)) s = `${slugify(byKey.get(c.parentKey)?.label ?? specByKey.get(c.parentKey)?.label ?? c.parentKey)}-${s}`;
    if (takenSlugs.has(s)) throw new Error(`slug ${s} for ${c.key} is taken`);
    takenSlugs.add(s);
    slugFor.set(c.key, s);
  }
  for (const r of renames) takenSlugs.add(r.slug);

  // decide the moves
  const sources = [...new Set(rules.flatMap((r) => r.from))];
  const finds = await prisma.find.findMany({
    where: { category: { in: sources }, status: { not: "REJECTED" } },
    select: { id: true, title: true, category: true, model: true },
  });
  const compiled = rules.map((r) => ({ r, any: r.any.map(compile), none: (r.none ?? []).map(compile) }));
  const tally = new Map<string, { n: number; ex: string[] }>();
  const moves: { id: string; from: string; to: string; rule: string; model: string | null }[] = [];
  let ambiguous = 0;
  const ambiguousEx: string[] = [];
  for (const f of finds) {
    const t = norm(f.title);
    const hits = compiled.filter((c) => c.r.from.includes(f.category) && c.any.some((re) => re.test(t)) && !c.none.some((re) => re.test(t)));
    if (!hits.length) continue;
    const top = Math.max(...hits.map((h) => h.r.weight ?? 0));
    const best = hits.filter((h) => (h.r.weight ?? 0) === top);
    const targets = new Set(best.map((h) => h.r.to));
    if (targets.size > 1) {
      ambiguous++;
      if (ambiguousEx.length < 8) ambiguousEx.push(`${f.title.slice(0, 70)}  [${[...targets].join(" | ")}]`);
      continue;
    }
    const hit = best[0];
    if (hit.r.to === f.category) continue;
    moves.push({ id: f.id, from: f.category, to: hit.r.to, rule: hit.r.id, model: f.model });
    const e = tally.get(hit.r.id) ?? { n: 0, ex: [] };
    e.n++;
    if (e.ex.length < samples) e.ex.push(f.title.slice(0, 90));
    tally.set(hit.r.id, e);
  }

  say(`${apply ? "" : "(dry) "}stage ${stage}: ${renames.length} renames, ${toCreate.length} categories to create, ${moves.length} finds to move, ${ambiguous} ambiguous left alone, ${finds.length} finds read`);
  for (const r of renames) say(`  rename ${r.key}: "${byKey.get(r.key)?.label}" -> "${r.label}", /${byKey.get(r.key)?.slug} -> /${r.slug} (redirect)`);
  let bad = 0;
  say("\n  moved | tree  | off   | rule");
  for (const r of rules) {
    const got = tally.get(r.id)?.n ?? 0;
    const off = r.expect ? Math.round(((got - r.expect) / r.expect) * 100) : null;
    const flag = off !== null && Math.abs(off) > 25 ? "  <-- >25% OFF" : "";
    if (flag) bad++;
    say(`  ${String(got).padStart(5)} | ${String(r.expect ?? "").padStart(5)} | ${off === null ? "     " : (off > 0 ? "+" : "") + off + "%"}`.padEnd(30) + ` | ${r.id}${flag}`);
    for (const x of tally.get(r.id)?.ex ?? []) say(`            ${x}`);
  }
  if (ambiguousEx.length) say(`\n  ambiguous examples (left alone):\n    ${ambiguousEx.join("\n    ")}`);
  const modelDrops = moves.filter((m) => m.model).length;
  say(`\n  ${bad} rules more than 25% off the tree; ${modelDrops} moved finds carry a model chip (kept only if the new category has that chip)`);
  const bySource = new Map<string, number>();
  for (const m of moves) bySource.set(m.from, (bySource.get(m.from) ?? 0) + 1);
  say(`  moved out of: ${[...bySource].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  if (!apply) return prisma.$disconnect();

  const batch = `category-pass-${stage}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const undoDoc = { batch, stage, created: [] as string[], renames: [] as object[], redirects: [] as string[], chips: [] as object[], moves: [] as object[] };
  const sortNext = new Map<string, number>();
  for (const c of live) if (c.parentKey) sortNext.set(c.parentKey, Math.max(sortNext.get(c.parentKey) ?? 0, c.sortOrder));

  await prisma.$transaction(
    async (tx) => {
      const log = (action: string, categoryKey: string, detail: object) => tx.categoryLog.create({ data: { action, categoryKey, actorName: ACTOR, detail: { ...detail, batch } } });
      for (const r of renames) {
        const old = byKey.get(r.key)!;
        await tx.categoryRedirect.create({ data: { fromSlug: old.slug, fromKey: r.key, toKey: r.key, batch } });
        await tx.category.update({ where: { key: r.key }, data: { label: r.label, slug: r.slug } });
        await log("RENAME", r.key, { from: { label: old.label, slug: old.slug }, to: { label: r.label, slug: r.slug } });
        undoDoc.renames.push({ key: r.key, label: old.label, slug: old.slug });
        undoDoc.redirects.push(old.slug);
      }
      for (const c of toCreate) {
        const sortOrder = (sortNext.get(c.parentKey) ?? 0) + 1;
        sortNext.set(c.parentKey, sortOrder);
        await tx.category.create({ data: { key: c.key, slug: slugFor.get(c.key)!, label: c.label, parentKey: c.parentKey, blurb: c.blurb ?? "", sortOrder, createdByName: ACTOR } });
        await log("CREATE", c.key, { label: c.label, slug: slugFor.get(c.key), parentKey: c.parentKey });
        undoDoc.created.push(c.key);
      }
      for (const chip of CHIPS) {
        if (!stageCats.has(chip.categoryKey)) continue;
        const have = await tx.categoryModel.findUnique({ where: { categoryKey_slug: { categoryKey: chip.categoryKey, slug: chip.slug } } });
        if (have) continue;
        await tx.categoryModel.create({ data: { ...chip, source: "staff" } });
        undoDoc.chips.push({ categoryKey: chip.categoryKey, slug: chip.slug });
      }
      const targets = [...new Set(moves.map((m) => m.to))];
      const chipsAt = new Map<string, Set<string>>();
      for (const k of targets) chipsAt.set(k, new Set((await tx.categoryModel.findMany({ where: { categoryKey: k }, select: { slug: true } })).map((x) => x.slug)));
      const groups = new Map<string, typeof moves>();
      for (const m of moves) groups.set(`${m.from}>${m.to}>${m.rule}`, [...(groups.get(`${m.from}>${m.to}>${m.rule}`) ?? []), m]);
      for (const g of groups.values()) {
        const to = g[0].to;
        const ids = g.map((m) => m.id);
        const keep = g.filter((m) => m.model && chipsAt.get(to)?.has(m.model)).map((m) => m.id);
        await tx.find.updateMany({ where: { id: { in: ids }, model: null }, data: { category: to } });
        await tx.find.updateMany({ where: { id: { in: ids }, model: { not: null }, NOT: { id: { in: keep } } }, data: { category: to, model: null } });
        await tx.find.updateMany({ where: { id: { in: keep } }, data: { category: to } });
        await tx.findMove.createMany({ data: g.map((m) => ({ findId: m.id, fromKey: m.from, toKey: m.to, alsoIn: [], rule: m.rule, batch })) });
      }
      // Rolleiflex finds in Rollei take the chip
      if (stageCats.has(CHIPS[0].categoryKey)) {
        const n = await tx.find.updateMany({ where: { category: CHIPS[0].categoryKey, model: null, title: { contains: "rolleiflex", mode: "insensitive" } }, data: { model: "rolleiflex" } });
        say(`  Rolleiflex chip set on ${n.count} finds`);
      }
      for (const m of moves) undoDoc.moves.push({ id: m.id, from: m.from, to: m.to, model: m.model });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  mkdirSync("docs/category-pass", { recursive: true });
  const file = `docs/category-pass/undo-${batch}.json`;
  writeFileSync(file, JSON.stringify(undoDoc));
  say(`\ndone: ${renames.length} renamed, ${toCreate.length} created, ${moves.length} finds moved (batch ${batch})\nundo: ${file}`);
  await prisma.$disconnect();
}

async function undo(prisma: Awaited<typeof import("../src/lib/prisma")>["prisma"], file: string, apply: boolean) {
  const u = JSON.parse(readFileSync(file, "utf8")) as { batch: string; created: string[]; renames: { key: string; label: string; slug: string }[]; redirects: string[]; chips: { categoryKey: string; slug: string }[]; moves: { id: string; from: string; to: string; model: string | null }[] };
  const say = (s: string) => console.log((apply ? "" : "(dry) ") + s);
  const here = await prisma.find.findMany({ where: { id: { in: u.moves.map((m) => m.id) } }, select: { id: true, category: true } });
  const cur = new Map(here.map((f) => [f.id, f.category]));
  const back = u.moves.filter((m) => cur.get(m.id) === m.to);
  say(`${back.length} of ${u.moves.length} finds are still where the pass put them and go back; ${u.created.length} categories removed if empty; ${u.renames.length} renames reverted`);
  const stuck: string[] = [];
  if (!apply) return prisma.$disconnect();
  await prisma.$transaction(
    async (tx) => {
      const byDest = new Map<string, typeof back>();
      for (const m of back) byDest.set(m.from, [...(byDest.get(m.from) ?? []), m]);
      for (const [from, g] of byDest) {
        await tx.find.updateMany({ where: { id: { in: g.map((m) => m.id) } }, data: { category: from } });
        for (const m of g.filter((x) => x.model)) await tx.find.update({ where: { id: m.id }, data: { model: m.model } });
      }
      await tx.findMove.deleteMany({ where: { batch: u.batch } });
      for (const c of u.chips) await tx.categoryModel.deleteMany({ where: { categoryKey: c.categoryKey, slug: c.slug } });
      for (const key of [...u.created].reverse()) {
        const [f, q, k] = await Promise.all([tx.find.count({ where: { category: key } }), tx.queueItem.count({ where: { category: key } }), tx.category.count({ where: { parentKey: key } })]);
        if (f || q || k) {
          stuck.push(key);
          continue;
        }
        await tx.findCategory.deleteMany({ where: { categoryKey: key } });
        await tx.category.delete({ where: { key } });
      }
      for (const r of u.renames) await tx.category.update({ where: { key: r.key }, data: { label: r.label, slug: r.slug } });
      await tx.categoryRedirect.deleteMany({ where: { fromSlug: { in: u.redirects }, batch: u.batch } });
      await tx.categoryLog.create({ data: { action: "UNDO", categoryKey: null, actorName: ACTOR, detail: { batch: u.batch, file } } });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  say(`undone${stuck.length ? `; kept (not empty): ${stuck.join(", ")}` : ""}`);
  await prisma.$disconnect();
}

if (process.argv[1]?.endsWith("apply-category-pass.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
