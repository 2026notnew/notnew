/**
 * A starting set of saved searches, added by "Add starter searches" on
 * Admin > Sources. Once added they live in the database: edit, pause or
 * delete them there. Global block and boost words (config.ts) apply on top.
 */
import type { Category, SourceSite } from "@prisma/client";

export type StarterSearch = {
  source: SourceSite;
  query: string;
  category: Category;
  minPrice?: number;
  excludeWords?: string[];
  boostWords?: string[];
};

const POSTER_EXCLUDE = ["second printing", "2nd printing", "later printing", "framed print"];
const WATCH_EXCLUDE = ["aftermarket", "redial", "refinished dial", "franken", "dial only", "case only", "strap only", "band only"];

export const STARTER_SEARCHES: StarterSearch[] = [
  // Rock posters
  { source: "EBAY", query: "fillmore poster original", category: "ROCK_POSTERS", excludeWords: POSTER_EXCLUDE, boostWords: ["bill graham", "first printing"] },
  { source: "EBAY", query: "family dog avalon poster", category: "ROCK_POSTERS", excludeWords: POSTER_EXCLUDE, boostWords: ["first printing"] },
  { source: "EBAY", query: "psychedelic concert poster 1960s", category: "ROCK_POSTERS", excludeWords: POSTER_EXCLUDE },
  { source: "EBAY", query: "concert handbill 1960s", category: "ROCK_POSTERS", excludeWords: POSTER_EXCLUDE },
  { source: "ETSY", query: "vintage concert poster", category: "ROCK_POSTERS", excludeWords: POSTER_EXCLUDE },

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
  { source: "EBAY", query: "vintage motorcycle gas tank", category: "MOTORCYCLES" },
  { source: "EBAY", query: "vintage harley davidson parts", category: "MOTORCYCLES" },
  { source: "EBAY", query: "vintage triumph motorcycle", category: "MOTORCYCLES" },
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
];
