import { createHash } from "node:crypto";

/**
 * Businesses that are never emailed, in any track. This repository is public, so names are kept only as
 * fingerprints of a word or of two words side by side, never spelled out.
 * To add one: node -e "console.log(require('crypto').createHash('sha256').update('two words').digest('hex').slice(0,16))"
 */
const NAMES = new Set(["9b674afc0e80553b", "f4b097cecf02ded9", "cd037b360072b14a", "1f1a4d92af8fbe2e", "08815a2008d2d205"]);
/** Kinds of business that are out whoever they are: basketball, and sports media or data. */
const KINDS = /\bbasketball\b|\bhoops?\b|\bsports? (?:media|data|analytics|network|broadcast\w*|betting)\b/i;

const print = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export function isExcluded(b: { name: string | null; category?: string | null }): boolean {
  if (KINDS.test(`${b.name ?? ""} . ${b.category ?? ""}`)) return true;
  const words = (b.name ?? "").toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w, i) => NAMES.has(print(w)) || (i > 0 && NAMES.has(print(`${words[i - 1]} ${w}`))));
}
