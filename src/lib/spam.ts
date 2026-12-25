/**
 * Keyword-spam check for finds (config/spam-rules.json holds every threshold).
 * Pure, so `npm run test:spam` covers it. A hit never drops a find: submitFind
 * saves it as Pending with the rule as its hold reason, and the importer holds
 * it for review in the daily queue.
 */
import cfg from "../../config/spam-rules.json" with { type: "json" };
import watch from "../../config/watch-brands.json" with { type: "json" };

export type SpamHit = { ruleId: string; name: string; reason: string };
export type SpamInput = { title: string; description?: string | null; url?: string | null };

const hit = (ruleId: string, name: string, detail: string): SpamHit => ({ ruleId, name, reason: `${ruleId}: ${name} (${detail})` });

const STOP = new Set("the and for with this that from are was has have not but you your all new old item find lot set pair one two very more only any can will its".split(" "));
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const words = (s: string) => fold(s).match(/[a-z0-9][a-z0-9'-]*/g) ?? [];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BRANDS = [...new Set([...cfg.brands, ...watch.brands.map((b) => fold(b.label))])];
const BRAND_RES = BRANDS.map((b) => ({ b, re: new RegExp(`(?<![a-z0-9])${escapeRe(b).replace(/\\? /g, "[ -]?")}(?![a-z0-9])`) }));
const PHRASES = new RegExp(`(?<![a-z0-9])(?:${cfg.S8.phrases.join("|")})(?![a-z0-9])`, "i");

/** Distinct brand names that appear in the text. */
export function brandsIn(text: string): string[] {
  const t = fold(text);
  return BRAND_RES.filter(({ re }) => re.test(t)).map(({ b }) => b);
}

function repeated(text: string, limit: number): string | null {
  const counts = new Map<string, number>();
  for (const w of words(text)) if (w.length >= cfg.S1.minWordLen && !STOP.has(w) && !/^\d+$/.test(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  for (const [w, n] of counts) if (n >= limit) return `"${w}" ×${n}`;
  return null;
}

const URL_RE = /https?:\/\/[^\s)>"']+|(?<![@\w])(?:www\.)[^\s)>"']+/gi;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
const PHONE_RE = /(?<![\w.])\+?\(?\d[\d\s().-]{7,}\d(?!\w)/g;
const CONTACT_RE = /\b(?:whats\s?app|telegram|wechat|signal me|text me|call me|call now|dm me|message me on|contact me (?:at|on)|cash\s?app|zelle|venmo|paypal\.me)\b/i;
// Rough emoji and dingbat ranges: the symbols spammers use as decoration.
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B06}\u{FE0F}]/gu;

function hostOf(u: string): string | null {
  try {
    return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function contactBait(text: string): string | null {
  const email = text.match(EMAIL_RE)?.[0];
  if (email) return "email address";
  for (const m of text.matchAll(PHONE_RE)) if (m[0].replace(/\D/g, "").length >= cfg.S6.minPhoneDigits && !/^\d{4}[-–]\d{4}$/.test(m[0])) return "phone number";
  const word = text.match(CONTACT_RE)?.[0];
  return word ? `"${word.toLowerCase()}"` : null;
}

function symbolSpam(text: string): string | null {
  const s = cfg.S5;
  if (text.length >= s.minLength) {
    const odd = text.replace(/[\p{L}\p{N}\s]/gu, "").replace(/[-'&.,"/()#$%]/g, "").length;
    if (odd / text.length >= s.symbolRatio) return "mostly symbols";
  }
  if (new RegExp(`([!?*~#$%^=+_<>|.-])\\1{${s.punctuationRun - 1},}`).test(text)) return "long run of punctuation";
  if ((text.match(EMOJI_RE) ?? []).length >= s.emoji) return "emoji spam";
  return null;
}

function capsRatio(text: string): { letters: number; ratio: number } {
  const letters = text.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "");
  return { letters: letters.length, ratio: letters.length ? upper.length / letters.length : 0 };
}

/** Every rule a submitted find trips, in rule order. Empty = clean. */
export function checkSpam(f: SpamInput, only?: readonly string[]): SpamHit[] {
  const title = f.title ?? "";
  const desc = f.description ?? "";
  const all = `${title}\n${desc}`;
  const hits: SpamHit[] = [];
  const on = (id: string) => !only || only.includes(id);

  if (on("S1")) {
    const t = repeated(title, cfg.S1.titleRepeat);
    const d = repeated(desc, cfg.S1.descRepeat);
    const toks = words(desc);
    const ratio = toks.length >= cfg.S1.minTokens ? new Set(toks).size / toks.length : 1;
    if (t) hits.push(hit("S1", cfg.S1.name, `title: ${t}`));
    else if (d) hits.push(hit("S1", cfg.S1.name, `description: ${d}`));
    else if (ratio < cfg.S1.maxUniqueRatio) hits.push(hit("S1", cfg.S1.name, `only ${Math.round(ratio * 100)}% distinct words`));
  }
  if (on("S2")) {
    const n = (title.match(/[|/•·;,\\]/g) ?? []).length;
    if (n >= cfg.S2.titleSeparators) hits.push(hit("S2", cfg.S2.name, `${n} separators in the title`));
  }
  if (on("S3")) {
    const t = brandsIn(title);
    const d = brandsIn(desc);
    if (t.length >= cfg.S3.titleBrands) hits.push(hit("S3", cfg.S3.name, `title names ${t.length} brands: ${t.slice(0, 5).join(", ")}`));
    else if (d.length >= cfg.S3.descBrands) hits.push(hit("S3", cfg.S3.name, `description names ${d.length} brands`));
  }
  if (on("S4")) {
    const t = capsRatio(title);
    const d = capsRatio(desc);
    if (t.letters >= cfg.S4.titleMinLetters && t.ratio >= cfg.S4.titleCapsRatio) hits.push(hit("S4", cfg.S4.name, "title"));
    else if (d.letters >= cfg.S4.descMinLetters && d.ratio >= cfg.S4.descCapsRatio) hits.push(hit("S4", cfg.S4.name, "description"));
  }
  if (on("S5")) {
    const s = symbolSpam(title) ?? symbolSpam(desc);
    if (s) hits.push(hit("S5", cfg.S5.name, s));
  }
  if (on("S6")) {
    const c = contactBait(all);
    if (c) hits.push(hit("S6", cfg.S6.name, c));
  }
  if (on("S7")) {
    const why: string[] = [];
    const links = desc.match(URL_RE) ?? [];
    if (links.length > cfg.S7.descLinks) why.push(`${links.length} links in the description`);
    for (const l of [...links, ...(f.url ? [f.url] : [])]) {
      const h = hostOf(l);
      if (h && cfg.S7.shorteners.includes(h)) {
        why.push(`short link ${h}`);
        break;
      }
    }
    if (f.url) {
      try {
        const u = new URL(f.url);
        const own = u.hostname.replace(/^www\./, "");
        if (u.username) why.push("login-style link");
        for (const p of cfg.S7.redirectParams) {
          const v = u.searchParams.get(p);
          const to = v && /^(?:https?:)?\/\/|^https?%3a/i.test(v) ? hostOf(v) : null;
          if (to && to !== own) {
            why.push(`link redirects to ${to}`);
            break;
          }
        }
      } catch {
        /* not a URL; submitFind rejects those first */
      }
    }
    if (why.length) hits.push(hit("S7", cfg.S7.name, why[0]));
  }
  if (on("S8")) {
    const m = all.match(PHRASES)?.[0];
    if (m) hits.push(hit("S8", cfg.S8.name, `"${m.toLowerCase()}"`));
  }
  return hits;
}

/** The importer's version: only the cheap rules, on title and note, as a review verdict. */
export function importerSpam(item: { title: string; note?: string | null }) {
  const h = checkSpam({ title: item.title, description: item.note ?? "" }, cfg.importer)[0];
  return h ? { action: "review" as const, ruleId: h.ruleId, name: h.name, reason: h.reason } : null;
}

/** One line for the hold badge and the log: every rule joined, the first one leads. */
export const holdReason = (hits: SpamHit[]): string | null => (hits.length ? hits.map((h) => h.reason).join("; ").slice(0, 280) : null);

/** Lower-case letters and digits only: "Rolex GMT-Master  II!" and "rolex gmt master ii" match. */
export const normalizeText = (s: string): string => fold(s).replace(/[^a-z0-9]+/g, " ").trim();

/** S9: the user already submitted this title within the window. `recent` holds their earlier titles. */
export function repeatOfOwn(title: string, recent: string[]): SpamHit | null {
  const n = normalizeText(title);
  return n && recent.some((t) => normalizeText(t) === n) ? hit("S9", cfg.S9.name, `submitted again within ${cfg.S9.days} days`) : null;
}

/** S10: someone else's find already carries this exact description. */
export const sameTextHit = (): SpamHit => hit("S10", cfg.S10.name, `same description submitted in the last ${cfg.S10.days} days`);

/** The per-account limit. `hour` and `day` count the user's submissions in the last hour and day. */
export function rateLimited(hour: number, day: number): string | null {
  const r = cfg.rateLimit;
  if (hour >= r.perHour) return `You've submitted ${hour} finds in the last hour. Please wait a bit before adding more.`;
  if (day >= r.perDay) return `You've reached today's limit of ${r.perDay} finds. Please come back tomorrow.`;
  return null;
}
export const SPAM_WINDOWS = { ownDays: cfg.S9.days, sameTextDays: cfg.S10.days };
