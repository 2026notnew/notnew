/**
 * Item condition: one fixed list, so the search filter stays clean.
 *
 * People pick it when they post a find; imported finds get a guess from the
 * source's own condition field (eBay, Reverb) or from words in the title and
 * the seller's text; anything else is UNKNOWN until staff set it on the edit
 * page or while approving. Plain module: the submit and edit forms use it too.
 */

export const CONDITIONS = ["NOS", "NEW_OPEN_BOX", "USED_EXCELLENT", "USED_GOOD", "USED_FAIR", "FOR_PARTS", "UNKNOWN"] as const;
export type ConditionKey = (typeof CONDITIONS)[number];

/** Full names, for the dropdowns and the search filter. */
export const CONDITION_LABELS: Record<ConditionKey, string> = {
  NOS: "NOS (new old stock)",
  NEW_OPEN_BOX: "New (open box)",
  USED_EXCELLENT: "Used: excellent",
  USED_GOOD: "Used: good",
  USED_FAIR: "Used: fair",
  FOR_PARTS: "For parts / not working",
  UNKNOWN: "Unknown",
};

/** Short names for the badge on a card. UNKNOWN shows no badge. */
export const CONDITION_BADGES: Record<ConditionKey, string> = {
  NOS: "NOS",
  NEW_OPEN_BOX: "Open box",
  USED_EXCELLENT: "Excellent",
  USED_GOOD: "Good",
  USED_FAIR: "Fair",
  FOR_PARTS: "For parts",
  UNKNOWN: "",
};

/** URL values for /search?cond=…, kept short and readable. */
export const CONDITION_SLUGS: Record<ConditionKey, string> = {
  NOS: "nos",
  NEW_OPEN_BOX: "open-box",
  USED_EXCELLENT: "excellent",
  USED_GOOD: "good",
  USED_FAIR: "fair",
  FOR_PARTS: "parts",
  UNKNOWN: "unknown",
};

export function isCondition(v: unknown): v is ConditionKey {
  return typeof v === "string" && (CONDITIONS as readonly string[]).includes(v);
}

/** A form value as a condition; anything else is UNKNOWN. */
export function parseCondition(v: unknown): ConditionKey {
  return isCondition(v) ? v : "UNKNOWN";
}

/**
 * /search ?cond= values to the conditions to show. null means no narrowing:
 * nothing picked, or every box ticked.
 */
export function conditionScope(raw: string | string[] | undefined): ConditionKey[] | null {
  const vals = new Set((Array.isArray(raw) ? raw : raw ? [raw] : []).map((v) => v.trim().toLowerCase()));
  const picked = CONDITIONS.filter((c) => vals.has(CONDITION_SLUGS[c]));
  return picked.length === 0 || picked.length === CONDITIONS.length ? null : picked;
}

/**
 * eBay condition ids (developer.ebay.com, "Item condition ID and name values").
 * Plain "Used" (3000) says nothing about grade, so it falls through to the words.
 */
const EBAY: Record<string, ConditionKey> = {
  "1000": "NOS", // New: the screen only lets New through on things dated 20+ years old
  "1500": "NEW_OPEN_BOX", // New other (see details)
  "1750": "NEW_OPEN_BOX", // New with defects
  "2000": "USED_EXCELLENT", // Certified refurbished
  "2010": "USED_EXCELLENT", // Excellent - refurbished
  "2020": "USED_GOOD", // Very good - refurbished
  "2030": "USED_GOOD", // Good - refurbished
  "2500": "USED_GOOD", // Seller refurbished
  "2750": "USED_EXCELLENT", // Like new
  "4000": "USED_GOOD", // Very good
  "5000": "USED_GOOD", // Good
  "6000": "USED_FAIR", // Acceptable
  "7000": "FOR_PARTS", // For parts or not working
};

/** Reverb condition slugs or display names. */
function fromReverb(v: string): ConditionKey {
  const s = v.toLowerCase().replace(/[\s_]+/g, "-");
  if (/non-?functioning/.test(s)) return "FOR_PARTS";
  if (/b-?stock/.test(s)) return "NEW_OPEN_BOX";
  if (/brand-?new/.test(s)) return "NOS";
  if (/mint|excellent/.test(s)) return "USED_EXCELLENT";
  if (/good/.test(s)) return "USED_GOOD"; // very-good and good
  if (/fair|poor/.test(s)) return "USED_FAIR";
  return "UNKNOWN";
}

/** The source's own condition field, when it has one. */
export function conditionFromSource(source: string, conditionId: string | null | undefined): ConditionKey {
  if (!conditionId) return "UNKNOWN";
  if (source === "EBAY") return EBAY[conditionId] ?? "UNKNOWN";
  if (source === "REVERB") return fromReverb(conditionId);
  return "UNKNOWN";
}

/*
 * Words, checked in this order; the first rule that matches wins. Broken goes
 * first, so "excellent condition but sold for parts" is For parts. "As is"
 * and "untested" are left out: auction houses and dealers say them about
 * working things too.
 */
const RULES: [ConditionKey, RegExp][] = [
  ["FOR_PARTS", /\b(for parts|parts only|parts or repair|parts\/repair|spares or repair|spares\/repair|for repair|needs repair|not working|not in working (order|condition)|non[- ]?working|does ?n[o']t work|non[- ]?functional)\b/i],
  // Abbreviations only in capitals: "Nos. 3 and 4" is not new old stock.
  ["NOS", /\b(N\.?O\.?S|NIB|NIOB)(?![\w.])|\bN\.O\.S\./],
  ["NOS", /\b(new old stock|dead ?stock|new in (original )?box|factory sealed|sealed in box)\b/i],
  ["NEW_OPEN_BOX", /\b(open(ed)?[- ]box|new,? (never|un)used|never been used|unused)\b/i],
  ["USED_FAIR", /\b(fair|poor|rough|well[- ]used|heavily used|well[- ]worn|heavy wear|project) condition\b|\b(well|heavily)[- ](used|worn)\b|\bneeds (some )?(work|restoration|tlc)\b/i],
  ["USED_EXCELLENT", /\b(excellent|mint|near[- ]mint|like[- ]new|superb|immaculate|pristine) (original )?condition\b|\bnear[- ]mint\b|\blike[- ]new\b/i],
  ["USED_GOOD", /\b((very )?good|great|nice|decent|working) (original |used |vintage )?condition\b|\b(fully )?working order\b/i],
];

/** A guess from the title and the seller's own text; UNKNOWN when nothing is said. */
export function guessCondition(...texts: (string | null | undefined)[]): ConditionKey {
  const text = texts.filter(Boolean).join("\n");
  if (!text) return "UNKNOWN";
  for (const [c, re] of RULES) if (re.test(text)) return c;
  return "UNKNOWN";
}

/** The source's field first, then the words. */
export function conditionFor(item: { source: string; conditionId?: string | null; title: string; sellerText?: string | null }): ConditionKey {
  const fromSource = conditionFromSource(item.source, item.conditionId);
  return fromSource !== "UNKNOWN" ? fromSource : guessCondition(item.title, item.sellerText);
}
