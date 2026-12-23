/**
 * Duplicate task detection (Item 7g): existing task names that look like the
 * one being typed. Runs in the app; the database still refuses exact
 * duplicates (same name in any letter case).
 */

const STOP_WORDS = new Set(["a", "an", "the", "and", "of", "for", "to", "on", "in", "with"]);

/** Lower case, punctuation removed, simple plurals made singular, filler words dropped. */
export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP_WORDS.has(w))
    .map(singular);
}

function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("es") && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function bigrams(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < text.length - 1; i++) {
    const pair = text.slice(i, i + 2);
    out.set(pair, (out.get(pair) ?? 0) + 1);
  }
  return out;
}

/** Sørensen–Dice similarity of two strings' letter pairs (0 to 1). */
function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const x = bigrams(a);
  const y = bigrams(b);
  let shared = 0;
  for (const [pair, count] of x) shared += Math.min(count, y.get(pair) ?? 0);
  return (2 * shared) / (a.length - 1 + (b.length - 1));
}

/**
 * How alike two task names are, from 0 (unrelated) to 1 (the same task
 * written differently: spacing, punctuation, letter case, word order, plurals).
 */
export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  const compactA = ta.join("");
  const compactB = tb.join("");
  if (compactA === compactB) return 1;
  if ([...ta].sort().join(" ") === [...tb].sort().join(" ")) return 1;
  // Words in common, counting joined words ("chaincase" = "chain case").
  const setB = new Set(tb);
  const shared = ta.filter((w) => setB.has(w) || compactB.includes(w)).length;
  const overlap = shared / Math.min(ta.length, tb.length);
  const wordScore = shared >= 2 || Math.min(ta.length, tb.length) === 1 ? overlap * 0.9 : overlap * 0.6;
  return Math.max(wordScore, dice(compactA, compactB));
}

export const SIMILAR_THRESHOLD = 0.75;

/** Up to `limit` existing items whose names look like `name`, most alike first. */
export function similarTasks<T extends { name: string }>(name: string, existing: T[], limit = 3): T[] {
  if (nameTokens(name).join("").length < 3) return [];
  return existing
    .map((item) => ({ item, score: nameSimilarity(name, item.name) }))
    .filter((x) => x.score >= SIMILAR_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit)
    .map((x) => x.item);
}
