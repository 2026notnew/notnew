/**
 * Nightly photo check, the pure parts: how one fetch is judged, and how a find's
 * run of nights turns into "leave it", "watch it" or "unpublish it".
 * The runner is scripts/check-photos.ts; the rule is written up in docs/photo-check.md.
 */

export type Verdict = "ok" | "fail" | "inconclusive" | "blocked";

export type Probe = {
  status: number | null; // null = no answer (timeout, DNS, reset)
  contentType: string | null;
  bytes: Uint8Array | null; // the first bytes of the body
  totalBytes: number | null; // from Content-Range or Content-Length, when known
};

const MIN_BYTES = 1024;

/** True when the first bytes are a JPEG, PNG, GIF, WebP, AVIF/HEIC, BMP, TIFF or SVG. */
export function looksLikeImage(b: Uint8Array | null): boolean {
  if (!b || b.length < 4) return false;
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8) return true; // JPEG
  if (b[0] === 0x89 && s(1, 3) === "PNG") return true;
  if (s(0, 3) === "GIF") return true;
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return true;
  if (s(4, 4) === "ftyp") return true; // AVIF / HEIC
  if (s(0, 2) === "BM") return true;
  if ((s(0, 4) === "II*\0" || s(0, 4) === "MM\0*")) return true; // TIFF
  const head = s(0, Math.min(b.length, 200)).trimStart().toLowerCase();
  return head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"));
}

/**
 * One photo URL: fail when the shop says it is gone (404, 410) or answers with something
 * that is not a picture (an HTML error page, "{}", a tiny placeholder); inconclusive when we
 * could not tell (timeout, reset, 429, 5xx); ok otherwise. The file's own first bytes win over
 * its Content-Type, because some CDNs label real JPEGs "binary/octet-stream".
 */
export function judge(p: Probe): Verdict {
  if (p.status === null) return "inconclusive";
  if (p.status === 429 || p.status === 408 || p.status >= 500) return "inconclusive";
  // 401/403: many shops (Shopify and Cloudflare stores) refuse a server's request for a photo that
  // still shows fine in a visitor's browser, so this tells us nothing about the photo. Not counted.
  if (p.status === 401 || p.status === 403) return "blocked";
  if (p.status >= 400) return "fail";
  if (p.status < 200 || p.status >= 300) return "inconclusive";
  if (!looksLikeImage(p.bytes)) return "fail";
  const size = p.totalBytes ?? p.bytes?.length ?? 0;
  if (size < MIN_BYTES && !/svg/i.test(p.contentType ?? "")) return "fail"; // 1x1 placeholders
  return "ok";
}

/** A find with several photos is only bad when none of them loads. */
export function findVerdict(urls: Verdict[]): Verdict {
  if (urls.length === 0) return "fail";
  if (urls.includes("ok")) return "ok";
  if (urls.includes("blocked")) return "blocked"; // might still load for visitors; never a reason to unpublish
  return urls.includes("inconclusive") ? "inconclusive" : "fail";
}

export type FindState = {
  fails: number; // nights in a row the photos failed outright
  doubts: number; // nights in a row we could not tell
  lastNight: string; // YYYY-MM-DD of the last night counted, so a second run the same day counts nothing
  lastStatus: string; // e.g. "404", "timeout"
  firstSeen: string;
};

export const FAILS_TO_UNPUBLISH = 2;
export const DOUBTS_TO_COUNT_AS_FAIL = 3;

export type Step = { state: FindState | null; action: "none" | "watch" | "unpublish" };

/** Moves one find's state forward by one night. */
export function nextState(prev: FindState | null, verdict: Verdict, night: string, note: string): Step {
  if (verdict === "ok") return { state: null, action: "none" };
  // Blocked: we can't see the photo from here, so nothing is counted (and a run of fails is cleared, as for ok).
  if (verdict === "blocked") return { state: null, action: "none" };
  const s: FindState = prev ? { ...prev } : { fails: 0, doubts: 0, lastNight: "", lastStatus: note, firstSeen: night };
  s.lastStatus = note;
  if (s.lastNight === night) {
    // Same night again (a rerun): nothing new to count.
    return { state: s, action: s.fails >= FAILS_TO_UNPUBLISH ? "unpublish" : "watch" };
  }
  s.lastNight = night;
  if (verdict === "fail") {
    s.fails += 1;
    s.doubts = 0;
  } else {
    // A doubtful night keeps what we had; three in a row count as one failure.
    s.doubts += 1;
    if (s.doubts >= DOUBTS_TO_COUNT_AS_FAIL) {
      s.fails += 1;
      s.doubts = 0;
    }
  }
  return { state: s, action: s.fails >= FAILS_TO_UNPUBLISH ? "unpublish" : "watch" };
}
