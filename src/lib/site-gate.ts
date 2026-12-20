/**
 * The shared password for outside visitors (SITE_PASSWORD in the env; unset turns it off).
 * Home-network visitors never see it. The cookie holds an HMAC of the password, so changing
 * the password signs everyone out. Web Crypto only, so the proxy can use it.
 */
export const GATE_COOKIE = "nn_gate";
export const GATE_DAYS = 30;

/** localhost, private addresses and .local names: the house, not the internet. */
export function isInsideHost(host: string | null): boolean {
  if (!host) return false;
  const h = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  return (
    h === "localhost" ||
    h === "::1" ||
    h.endsWith(".local") ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

export function gateEnabled(): boolean {
  return Boolean(process.env.SITE_PASSWORD);
}

export async function gateToken(password = process.env.SITE_PASSWORD ?? ""): Promise<string> {
  const secret = process.env.SITE_GATE_SECRET || "notnew-site-gate";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(password));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only same-site paths, so the form can't be used to bounce people elsewhere. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}
