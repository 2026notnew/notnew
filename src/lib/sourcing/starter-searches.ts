/**
 * A starting set of saved searches, added by "Add starter searches" on
 * Admin > Sources. Once added they live in the database: edit, pause or
 * delete them there. Global block and boost words (config.ts) apply on top.
 */
import type { SourceSite } from "@prisma/client";

export type StarterSearch = {
  source: SourceSite;
  query: string;
  category: string;
  minPrice?: number;
  excludeWords?: string[];
  boostWords?: string[];
};

const POSTER_EXCLUDE = ["second printing", "2nd printing", "later printing", "framed print"];
const WATCH_EXCLUDE = ["aftermarket", "redial", "refinished dial", "franken", "dial only", "case only", "strap only", "band only"];

export const STARTER_SEARCHES: StarterSearch[] = [
  // Rock posters
  { source: "EBAY", query: "fillmore poster original", category: "POSTERS", excludeWords: POSTER_EXCLUDE, boostWords: ["bill graham", "first printing"] },
  { source: "EBAY", query: "family dog avalon poster", category: "POSTERS", excludeWords: POSTER_EXCLUDE, boostWords: ["first printing"] },
  { source: "EBAY", query: "psychedelic concert poster 1960s", category: "POSTERS", excludeWords: POSTER_EXCLUDE },
  { source: "EBAY", query: "concert handbill 1960s", category: "POSTERS", excludeWords: POSTER_EXCLUDE },
  { source: "ETSY", query: "vintage concert poster", category: "POSTERS", excludeWords: POSTER_EXCLUDE },

  // Petroliana
  { source: "EBAY", query: "porcelain gas station sign", category: "PETROLIANA" },
  { source: "EBAY", query: "gas pump globe", category: "PETROLIANA", boostWords: ["glass body", "gill"] },
  { source: "EBAY", query: "vintage oil can", category: "PETROLIANA" },
  { source: "EBAY", query: "vintage motor oil sign", category: "PETROLIANA" },
  { source: "ETSY", query: "vintage gas station", category: "PETROLIANA" },

  // Automotive
  { source: "EBAY", query: "vintage speed equipment hot rod", category: "AUTOMOTIVE" },
  { source: "EBAY", query: "vintage car dealer sign", category: "AUTOMOTIVE" },
  { source: "EBAY", query: "vintage car emblem badge", category: "AUTOMOTIVE" },
  { source: "EBAY", query: "vintage steering wheel", category: "AUTOMOTIVE" },

  // Garage and tools
  { source: "EBAY", query: "vintage snap-on tool box", category: "GARAGE_TOOLS" },
  { source: "EBAY", query: "gerstner machinist chest", category: "GARAGE_TOOLS" },
  { source: "EBAY", query: "vintage garage advertising", category: "GARAGE_TOOLS" },
  { source: "ETSY", query: "vintage tool box", category: "GARAGE_TOOLS" },

  // Motorcycles
  { source: "EBAY", query: "vintage motorcycle gas tank", category: "MOTORCYCLES_PARTS" },
  { source: "EBAY", query: "vintage harley davidson parts", category: "MOTORCYCLES_PARTS" },
  { source: "EBAY", query: "vintage triumph motorcycle", category: "MOTORCYCLES" },
  // Sneakers: secondary market only; src/lib/sneakers.ts screens out new drops.
  { source: "EBAY", query: "vintage nike sneakers 1980s", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica", "custom", "pre-order"] },
  { source: "EBAY", query: "air jordan 1985 original", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica", "custom", "retro 2025", "2026"] },
  { source: "EBAY", query: "deadstock 1990s sneakers", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica", "custom"] },
  { source: "EBAY", query: "nike sample sneakers", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica", "custom"] },
  { source: "EBAY", query: "vintage adidas made in west germany shoes", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica"] },
  { source: "EBAY", query: "vintage converse made in usa", category: "CLOTHING_FOOTWEAR_SNEAKERS", excludeWords: ["replica"] },
  { source: "EBAY", query: "vintage motorcycle helmet", category: "MOTORCYCLES" },

  // Watches
  { source: "EBAY", query: "vintage omega seamaster", category: "WATCHES", minPrice: 250, excludeWords: WATCH_EXCLUDE },
  { source: "EBAY", query: "vintage heuer chronograph", category: "WATCHES", minPrice: 250, excludeWords: WATCH_EXCLUDE },
  { source: "EBAY", query: "vintage seiko automatic", category: "WATCHES", excludeWords: WATCH_EXCLUDE },
  { source: "EBAY", query: "vintage longines", category: "WATCHES", excludeWords: WATCH_EXCLUDE },
  { source: "ETSY", query: "vintage wristwatch", category: "WATCHES", excludeWords: WATCH_EXCLUDE },

  // Mid-century modern
  { source: "EBAY", query: "mid century modern lamp", category: "MID_CENTURY_MODERN" },
  { source: "EBAY", query: "danish teak sideboard", category: "MID_CENTURY_MODERN" },
  { source: "EBAY", query: "herman miller eames vintage", category: "MID_CENTURY_MODERN" },
  { source: "ETSY", query: "mid century modern lamp", category: "MID_CENTURY_MODERN" },
  { source: "ETSY", query: "danish teak", category: "MID_CENTURY_MODERN" },

  // Music. Reverb only returns gear made 20+ years ago, so its queries can be
  // broad; the boost words lift the eras collectors chase.
  { source: "REVERB", query: "fender", category: "GUITARS", boostWords: ["blackface", "tweed", "pre-cbs"] },
  { source: "REVERB", query: "gibson", category: "GUITARS", boostWords: ["paf", "kalamazoo", "goldtop"] },
  { source: "REVERB", query: "tube amp", category: "MI_AMPS", boostWords: ["tweed", "blackface", "plexi"] },
  { source: "REVERB", query: "drum kit", category: "MI_ORCHESTRAL", boostWords: ["ludwig", "slingerland", "rogers"] },
  { source: "REVERB", query: "synthesizer", category: "MUSIC_INSTRUMENTS", boostWords: ["moog", "arp", "oberheim"] },
  { source: "EBAY", query: "vintage stereo receiver", category: "MUSIC_HIFI", boostWords: ["marantz", "mcintosh", "sansui"] },
  { source: "EBAY", query: "vintage turntable", category: "MUSIC_HIFI", boostWords: ["thorens", "garrard"] },
  { source: "EBAY", query: "first pressing vinyl lp", category: "MUSIC_RECORDS", excludeWords: ["reissue", "repress"], boostWords: ["original pressing", "promo"] },
  { source: "EBAY", query: "vintage jukebox", category: "ARCADE_PINBALL", boostWords: ["wurlitzer", "seeburg", "rock-ola"] },
  { source: "ETSY", query: "vintage record player", category: "MUSIC_HIFI" },

  // Forums & niche sites (src/lib/sourcing/feeds.ts): every post in the
  // category's for-sale feeds, newest first.
  { source: "FORUMS", query: "*", category: "AUTOMOTIVE", boostWords: ["flathead", "scta", "barn find", "survivor"] },
  { source: "FORUMS", query: "*", category: "GARAGE_TOOLS", boostWords: ["snap-on", "gerstner", "craftsman", "machinist"] },

  // GSA Auctions (federal surplus). Only lots whose name dates them 20+ years
  // back or says vintage get through, so these can be broad.
  { source: "GSA_AUCTIONS", query: "jeep|truck|pickup|sedan|coupe|wagon|bus|fire engine|ambulance", category: "AUTOMOTIVE" },
  { source: "GSA_AUCTIONS", query: "motorcycle|harley|indian motorcycle|indian chief|indian scout|scooter", category: "MOTORCYCLES" },
  { source: "GSA_AUCTIONS", query: "lathe|mill|anvil|drill press|machinist|tool chest|welder|vise", category: "GARAGE_TOOLS" },
  { source: "GSA_AUCTIONS", query: "sign|gas pump|globe|oil can", category: "PETROLIANA" },
  { source: "GSA_AUCTIONS", query: "herman miller|eames|knoll|steelcase|chair|desk|lamp", category: "MID_CENTURY_MODERN" },
  { source: "GSA_AUCTIONS", query: "piano|organ|guitar|drum|trumpet|trombone|tuba|amplifier|turntable|jukebox", category: "MUSICAL_INSTRUMENTS" },
];
