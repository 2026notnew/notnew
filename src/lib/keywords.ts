/**
 * Keyword guards for the importer's category and theme rules
 * (config/keyword-guards.json): phrases that never count, and weak words that
 * count only beside a confirming one. Pure apart from reading the config.
 * Texts are padded lower-case word strings, as words() in posters.ts makes them.
 */
import guards from "../../config/keyword-guards.json" with { type: "json" };
import { words } from "./posters.ts";

export type Guards = { not: string[]; confirm: Record<string, string[]> };

export const GUARDS = guards as Guards & { _why?: string };

const has = (text: string, kw: string) => text.includes(words(kw));

/** The text with every "not" phrase blanked, so "super record" can't match "record". */
export function guarded(text: string, g: Guards = GUARDS): string {
  let out = text;
  for (const p of g.not) out = out.split(words(p)).join(" ");
  return out;
}

/** A keyword hit in already-guarded text; a weak keyword also needs one of its confirming words. */
export function keywordHit(text: string, kw: string, g: Guards = GUARDS): boolean {
  if (!has(text, kw)) return false;
  const need = g.confirm[words(kw).trim()];
  return !need || need.some((c) => has(text, c));
}

/** True when any keyword hits the text, after the guards. */
export function matchesAny(text: string, keywords: string[], g: Guards = GUARDS): boolean {
  const t = guarded(text, g);
  return keywords.some((k) => keywordHit(t, k, g));
}
