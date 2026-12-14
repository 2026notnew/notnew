import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * GET a URL as Chrome would (scripts/browser-fetch.py, curl-cffi with Chrome's
 * TLS fingerprint). Many shops' firewalls refuse Node's fetch on its TLS
 * handshake alone and serve this; used after a refusal, never first.
 */
export type Fetched = { status: number; finalUrl: string; body: string } | null;

/** Answers that mean "not you" rather than anything about the listing. */
export const REFUSED = new Set([401, 403, 406, 429, 503]);

const UV = process.env.UV_BIN ?? join(homedir(), ".local/bin/uv");
const SCRIPT = join(process.cwd(), "scripts", "browser-fetch.py");

export function browserGet(url: string, accept = "text/html,application/xhtml+xml"): Promise<Fetched> {
  return new Promise((resolve) => {
    execFile(UV, ["run", "--quiet", "--script", SCRIPT, url, accept], { timeout: 40_000, maxBuffer: 16 << 20 }, (err, out) => {
      if (err) return resolve(null);
      try {
        resolve(JSON.parse(out) as Fetched);
      } catch {
        resolve(null);
      }
    });
  });
}
