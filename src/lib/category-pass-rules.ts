/**
 * Rules for the 2026-12-26 category pass: the new categories, the renames and
 * the title-word rules that file finds into them. Pure data and helpers, shared
 * by scripts/apply-category-pass.ts (the one-off move) and src/lib/category-pass.ts
 * (the importer, so new finds land in the same subcategories). Nothing here
 * deletes, merges or rolls up a category.
 */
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
N("ART_PAINTINGS", "Portraits", ["portraits?"], { none: ["tintypes?", "photographs?", "studio portraits?"], expect: 18 });
N("ART_PAINTINGS", "Landscapes & Seascapes", ["landscapes?", "seascapes?"], { expect: 13 });
N("ART_PAINTINGS", "Abstract", ["abstract"], { none: ["dictionary", "books?"], expect: 17 });
N("ART_SCULPTURE", "Bronze", ["bronze"], { none: ["rings?", "hibachi", "trays?", "vases?", "umbrella stands?"], expect: 59 });
N("ART_SCULPTURE", "Wood Carvings", ["carved", "wood(?:en)? carvings?", "carvings?"], { none: ["soapstone", "bread ?boards?", "interiors?"], expect: 44 });
N("ART_SCULPTURE", "Busts & Figures", ["busts?", "statues?", "figures?", "figurines?"], { none: ["resident evil", "lara croft", "tomb raider", "licker", "stack figure", "action figures?"], expect: 15 });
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
N("BOOKS_PAPER_EPHEMERA", "Autographs & Signed Photos", ["signed", "autographs?", "autographed", "signatures?"], { none: ["signed (?:first )?(?:editions?|copy|copies)", "(?:first|1st) editions?", "novels?", "books?", "copy of", "presentation copy"], from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 186 });
N("BOOKS_PAPER_EPHEMERA", "Advertisements & Cards", ["advertisements?", "adverts?", "trade cards?", "postcards?"], { from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 64 });
N("BOOKS_PAPER_EPHEMERA", "Letters & Documents", ["letters?", "documents?", "manuscripts?"], { none: ["^(?:the )?letters (?:to|of|from)", "stamps?", "manuscripts?:"], from: ["BOOKS_PAPER_EPHEMERA", "BOOKS_PAPER"], expect: 16 });
N("MAPS_GLOBES", "City Plans & Street Maps", ["goad", "city plans?", "street plans?", "street maps?", "fire insurance"], { from: ["MAPS_GLOBES", "BOOKS_PAPER"], expect: 60 });
N("MAPS_GLOBES", "Views & Plates", ["david roberts", "holy land", "nubia", "roberts"], { from: ["MAPS_GLOBES", "BOOKS_PAPER"], expect: 60 });
N("RARE_BOOKS", "First Editions", ["first editions?", "1st editions?"], { from: ["RARE_BOOKS", "BOOKS_PAPER"], expect: 81 });
N("RARE_BOOKS", "Signed & Inscribed", ["signed", "inscribed", "inscriptions?"], { from: ["RARE_BOOKS", "BOOKS_PAPER"], expect: 40 });

// ---- Clothing & Jewelry (garment types sit beside Women's / Men's / Unisex; nothing moves out of them but their own loose finds)
N("CLOTHING_FASHION", "Jackets & Coats", ["jackets?", "coats?", "sukajan", "parkas?", "blazers?"], { none: ["panel coat", "coat (?:racks?|stands?|hooks?|trees?)", "hat (?:and|&)? ?coat", "coat (?:and|&) hat", "umbrella stand", "hall stand", "hall tree"], from: ["CLOTHING_FASHION", "CLOTHING_MENS", "CLOTHING_WOMENS", "CLOTHING_UNISEX"], expect: 135 });
N("CLOTHING_FASHION", "Kimono & Obi", [], { slug: "kimono-obi" });
N("CLOTHING_BAGS_ACCESSORIES", "Louis Vuitton", ["louis vuitton", "vuitton"], { expect: 42 });
N("CLOTHING_BAGS_ACCESSORIES", "Chanel", ["chanel"], { expect: 25 });
N("CLOTHING_BAGS_ACCESSORIES", "Hermès", ["hermes", "birkin", "kelly (?:bag|handbag|wallet)"], { expect: 25, slug: "hermes" });
N("JEWELRY", "Brooches", ["brooch(?:es)?"], { expect: 40 });
N("JEWELRY", "Earrings", ["earrings?", "ear clips?"], { expect: 38 });
N("JEWELRY", "Necklaces & Pendants", ["necklaces?", "pendants?", "lockets?"], { expect: 37 });

// ---- Collectibles
N("FILM_TV", "Storyboards & Production Art", ["storyboards?", "concept art", "production art", "production cels?"], { expect: 25 });
N("NATURAL_HISTORY", "Fossils & Meteorites", ["fossils?", "meteorites?", "mammoth", "trilobites?", "ammonites?", "tooth", "teeth"], { none: ["bookends?", "stone column"], expect: 55 });
N("SHAVING", "Safety Razors", ["safety razors?"], { expect: 51 });
N("SHAVING", "Straight Razors", ["straight razors?", "cut ?throat razors?"], { expect: 22 });
M("tiki mugs out of Curiosities", "TIKI", ["CURIOSITIES"], ["tiki"], { expect: 20 });
M("Hawaiian shirts out of Curiosities", "CLOTHING_MENS", ["CURIOSITIES"], ["(?:hawaiian|aloha) shirts?"], { expect: 20 });
M("Nike sneakers out of Curiosities", "CLOTHING_FOOTWEAR_SNEAKERS", ["CURIOSITIES"], ["nike"], { none: ["shirts?", "tees?", "t-shirts?", "hoodies?"], expect: 31 });
M("doors out of Curiosities", "SALVAGE_DOORS_HARDWARE", ["CURIOSITIES"], ["doors?", "doorknobs?", "door knockers?"], { none: ["olieverf", "bloemstilleven"], expect: 20 });
M("lamps out of Curiosities", "SALVAGE_LIGHTING", ["CURIOSITIES"], ["street lamps?", "lamp posts?", "gas lamps?", "lamps?"], { expect: 20 });
M("watch advertisements out of Wristwatches", "ADVERTISING_WATCHES", ["WATCHES"], ["advertisements?", "print ads?"], { expect: 66 });

// ---- Electronics
N("MUSIC_HIFI", "Amplifiers & Receivers", ["amplifiers?", "amps?", "receivers?"], { none: ["wireless", "mikroport", "sennheiser"], expect: 210 });
N("MUSIC_HIFI", "Turntables", ["turntables?", "record players?"], { expect: 57 });
N("MUSIC_HIFI", "Tuners", ["tuners?"], { expect: 54 });
N("MUSIC_HIFI", "Cassette & Reel-to-Reel Decks", ["cassette", "reel(?:[- ]to[- ]reel)?", "tape decks?", "decks?"], { none: ["walkman", "video"], expect: 140 });
N("MUSIC_HIFI", "Speakers", ["speakers?", "loudspeakers?"], { expect: 46 });
const PHONES = N("ELECTRONICS", "Telephones", ["telephones?", "western electric"], { from: ["ELECTRONICS"] });
// License plates: the importer's keyword rule misses plurals and "porcelain license" is a ceramics guard, so plates landed in Curiosities, the Automobilia parent and unrelated categories.
M("license plates and toppers into License Plates & Toppers", "AUTOMOBILIA_PLATES",
  ["CURIOSITIES", "AUTOMOTIVE_AUTOMOBILIA", "AUTOMOTIVE", "AUTOMOTIVE_MOTORSPORT", "MOTORCYCLES", "CERAMICS", "CERAMICS_PLATES_TABLEWARE", "SIGNS", "PETROLIANA", "ADVERTISING", "SILVER_METALWARE", "GAMES_TOYS", "HOME_DECOR_DECORATIVE_OBJECTS", "LIGHTING"],
  ["licen[cs]e plates?", "number plates?", "(?:vanity|dealer) plates?", "plate toppers?"],
  { none: ["tin plates?", "hot plates?", "bicycle", "bike"], weight: 3 });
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
N("MILITARIA", "Japanese Swords", ["katana", "samurai swords?", "japanese swords?", "wakizashi", "tanto", "nihonto"], { none: ["armou?r", "yoroi", "kabuto", "tsuba", "guards?", "fittings?"], expect: 270 });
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
N("MOTORCYCLES", "Norton", ["norton"], { none: ["yamaha", "midsomer", "decals?"], expect: 24 });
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
N("TOOLS_WOODWORKING", "Moulding Planes & Cutters", ["mou?lders?", "mou?lding planes?", "cutters?"], { none: ["cigar", "washer", "tank"], expect: 39 });
N("TOOLS_WOODWORKING", "Hammers", ["hammers?"], { none: ["whey", "servings", "hardcover"], expect: 21 });
N("TOOLS_MEASURING", "Levels", ["levels?"], { expect: 130 });
N("TOOLS_MEASURING", "Rules", ["rules?", "rulers?"], { expect: 91 });
N("TOOLS_MEASURING", "Squares & Bevels", ["squares?", "bevels?"], { expect: 127 });
N("TOOLS_MEASURING", "Gauges", ["gauges?", "gages?"], { expect: 64 });
const MACHINIST = N("TOOLS_CHESTS", "Machinist Chests", ["machinists?", "gerstner", "patternmaker'?s"], { weight: 1, expect: 213 });
RULES.push({ id: "pass: Machinist Chests, plain tool chests (TOOLS_CHESTS)", to: MACHINIST, from: ["TOOLS_CHESTS"], any: ["tool chests?", "kennedy (?:tool|chest|box)"], none: ["chair", "armchair", "blueprints?", "sofa", "snap-on", "craftsman", "mechanic'?s", "roll(?:ing)? (?:cabinets?|carts?)", "(?:top|intermediate|flip-top) (?:chests?|boxes)"] });
N("TOOLS_CHESTS", "Mechanics' Chests & Cabinets", ["snap-on", "craftsman", "mechanic'?s", "(?:top|roll(?:ing)?|side|base|intermediate|flip-top) (?:tool )?(?:chests?|cabinets?)", "roll(?:ing)? (?:cabinets?|carts?)", "wall cabinet"], { none: ["chair", "armchair", "blueprints?", "sofa"], slug: "mechanics-chests-cabinets" });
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
const NOT_TRAINS = ["dump trucks?", "bus terminal", "mail truck", "churn", "fretsaw", "damo"];
for (const [to, any] of TRAIN_MAKERS) M(`${to} trains out of Die-cast & Models`, to, ["GAMES_TOYS_DIECAST_MODEL_VEHICLES"], any, { weight: 2, none: NOT_TRAINS });
M("other trains out of Die-cast & Models", "TRAINS", ["GAMES_TOYS_DIECAST_MODEL_VEHICLES"], ["trains?", "locomotives?", "railway", "railroad", "o gauge", "ho gauge", "tenders?", "rolling stock", "boxcars?", "cabooses?", "freight cars?", "passenger cars?", "gauge", "live steam", "steam engines?", "mth", "accucraft", "kit built", "tinplate"], { weight: 1 });
N("TOYS_TIN_WINDUP", "Robots & Space Toys", ["robots?", "space", "rockets?", "astronauts?", "spaceships?"], { none: ["cameras?", "radios?", "leather", "recorder", "lens", "zenith", "battery[- ]operated"], from: ["TOYS_TIN_WINDUP", "GAMES_TOYS"], expect: 53 });
N("TOYS_TIN_WINDUP", "Battery-Operated", ["battery[- ]operated"], { from: ["TOYS_TIN_WINDUP", "GAMES_TOYS"], weight: 2, expect: 51 });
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
