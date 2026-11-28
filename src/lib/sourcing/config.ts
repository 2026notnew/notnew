/**
 * Settings for the daily finds queue. Plain data, no imports: edit and
 * redeploy. Search terms themselves live in the database (Admin > Sources).
 */

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const QUEUE = {
  /** New candidates put in front of you each day. */
  dailySize: Math.max(0, Math.round(envNumber("QUEUE_DAILY_SIZE", 100))),
  /** Share of the daily list located in the US; the rest comes from abroad. */
  usShare: Math.min(1, Math.max(0, envNumber("QUEUE_US_SHARE", 0.75))),
  /** Most picks one saved search can take in a day. */
  perSearchCap: 10,
  /** Most picks one seller or shop can take in a day. */
  perSellerCap: 3,
  /** Queued candidates you haven't looked at drop off after this many days. */
  reviewDays: 7,
  /** Pool rows a search hasn't returned for this many days are dropped. */
  poolDays: 3,
  /** Results asked for per search and market on each run. */
  fetchLimit: 50,
  /** Etsy items must be at least this old ("vintage" on Etsy means 20+). */
  minAgeYears: 20,
};

/** Sources that can search abroad. The others are US-only or set per site. */
export const ABROAD_SOURCES: string[] = ["EBAY", "ETSY", "REVERB"];

/**
 * Countries searched for the "abroad" share, one per search per day, rotating
 * so each search visits a different country each day. `code` is what eBay's
 * itemLocationCountry filter takes; `name` is what Etsy's shop_location takes.
 */
export const ABROAD: { code: string; name: string }[] = [
  { code: "GB", name: "United Kingdom" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "IT", name: "Italy" },
  { code: "JP", name: "Japan" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "NL", name: "Netherlands" },
  { code: "BE", name: "Belgium" },
  { code: "SE", name: "Sweden" },
  { code: "DK", name: "Denmark" },
  { code: "ES", name: "Spain" },
  { code: "CH", name: "Switzerland" },
  { code: "AT", name: "Austria" },
];

/**
 * Rough US dollar rates, used only for the $100 floor and for showing a price
 * in dollars when a source doesn't convert it. Update when they drift.
 */
export const USD_PER: Record<string, number> = {
  USD: 1,
  GBP: 1.27,
  EUR: 1.08,
  CAD: 0.72,
  AUD: 0.65,
  NZD: 0.59,
  JPY: 0.0066,
  SEK: 0.094,
  DKK: 0.145,
  NOK: 0.092,
  CHF: 1.13,
  PLN: 0.25,
  MXN: 0.055,
};

/**
 * Words that mean "not the real old thing". Matched as whole words on the
 * title, after lowercasing and turning punctuation into spaces, so
 * "Mid-Century-Style" matches "style". Each saved search can add its own.
 */
export const BLOCK_WORDS: string[] = [
  "replica",
  "reproduction",
  "repro",
  "reprint",
  "re print",
  "reissue",
  "re issue",
  "remake",
  "facsimile",
  "homage",
  "inspired",
  "style",
  "look alike",
  "lookalike",
  "fake",
  "knockoff",
  "knock off",
  "giclee",
  "art print",
  "canvas print",
  "poster print",
  "digital download",
  "printable",
  "3d printed",
  "3d print",
  "made to order",
  "custom made",
  "personalized",
];

/** Words that make a candidate more interesting. Each hit adds to its score. */
export const BOOST_WORDS: string[] = [
  "original",
  "rare",
  "signed",
  "first printing",
  "1st printing",
  "nos",
  "new old stock",
  "provenance",
  "one owner",
  "barn find",
  "survivor",
  "dealer",
  "factory",
  "prototype",
  "porcelain",
  "neon",
  "patina",
  "matching numbers",
  "estate",
];

/** Words that place an item in time when the title gives no year. */
export const ERA_WORDS: [string, number][] = [
  ["victorian", 1880],
  ["art nouveau", 1900],
  ["edwardian", 1905],
  ["antique", 1910],
  ["art deco", 1930],
  ["prewar", 1935],
  ["pre war", 1935],
  ["wwii", 1943],
  ["ww2", 1943],
  ["mid century", 1958],
  ["midcentury", 1958],
  ["atomic age", 1957],
  ["space age", 1966],
  ["psychedelic", 1968],
];

/** Words that say "old" without a date; enough to keep a listing marked New. */
export const VINTAGE_WORDS: string[] = [
  "vintage",
  "antique",
  "nos",
  "new old stock",
  "old stock",
];
