/**
 * robots.txt, read the standard way (RFC 9309): the group for our own
 * product token if a site has one, else the "*" group; the longest matching
 * Allow or Disallow rule wins, and Allow wins a tie; "*" matches anything
 * and "$" anchors the end. Crawl-delay isn't in the standard but many small
 * sites use it, so it's honored too. Pure: no network, no imports.
 */

/** The user agent every niche-site request carries. No personal details. */
export const BOT_TOKEN = "NotNewBot";
export const BOT_USER_AGENT = `${BOT_TOKEN}/1.0 (+https://notnew.com)`;

export type Robots = {
  rules: { allow: boolean; pattern: string }[];
  crawlDelay: number | null;
};

export const ALLOW_ALL: Robots = { rules: [], crawlDelay: null };
export const DENY_ALL: Robots = { rules: [{ allow: false, pattern: "/" }], crawlDelay: null };

export function parseRobots(txt: string, token = BOT_TOKEN): Robots {
  type Group = { agents: string[]; rules: Robots["rules"]; crawlDelay: number | null };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      // An empty Disallow allows everything, so it adds no rule.
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
    } else if (key === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelay = n;
    }
  }

  const ours = token.toLowerCase();
  const mine = groups.filter((g) => g.agents.includes(ours));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  if (!chosen.length) return ALLOW_ALL;
  const delays = chosen.map((g) => g.crawlDelay).filter((d): d is number => d !== null);
  return {
    rules: chosen.flatMap((g) => g.rules),
    crawlDelay: delays.length ? Math.max(...delays) : null,
  };
}

function matchLength(pattern: string, path: string): number {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(
    "^" +
      body
        .split("*")
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*") +
      (anchored ? "$" : ""),
  );
  return re.test(path) ? body.length : -1;
}

/** Whether robots.txt lets us fetch a path (with its query string). */
export function robotsAllows(robots: Robots, pathAndQuery: string): boolean {
  let best = -1;
  let allowed = true;
  for (const r of robots.rules) {
    const n = matchLength(r.pattern, pathAndQuery);
    if (n > best) {
      best = n;
      allowed = r.allow;
    } else if (n >= 0 && n === best && r.allow) {
      allowed = true;
    }
  }
  return allowed;
}
