// Is this paragraph that one, edited? Used where a wrong yes would tell the
// writer something false, so it wants more than locate.ts does.
//
// No import from "obsidian".

import { LONG_ENOUGH, weightOf, wordsOf } from './locate';

/** Of the words of the shorter text, so many must be in the other one. */
const MOST = 0.5;

/** Two paragraphs of one note with so many words in a row in common are written after one pattern, as the days of a diary are. The next one will have them too. */
export const FORMULA = 6;

/** Every row of words that is just so long. */
export function rowsOf(words: string[], least = LONG_ENOUGH): Set<string> {
  const rows = new Set<string>();
  let sum = 0;
  let from = 0;
  for (const [i, w] of words.entries()) {
    sum += weightOf(w);
    while (sum - weightOf(words[from] ?? '') >= least * 12) sum -= weightOf(words[from++] ?? '');
    if (sum >= least * 12) rows.add(words.slice(from, i + 1).join(' '));
  }
  return rows;
}

export const shareAny = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

/** Is one text the other one, edited? Chance does not put the same eight words in a row in both. */
export function isEditOf(older: string, now: string): boolean {
  const [a, b] = [wordsOf(older), wordsOf(now)];
  if (!shareAny(rowsOf(a), rowsOf(b))) return false;
  const [one, two] = [new Set(a), new Set(b)];
  return [...one].filter((w) => two.has(w)).length >= Math.min(one.size, two.size) * MOST;
}

/** Of the words of the longer text, so many are in the other one too: 0 to 1. */
function nearness(a: string, b: string): number {
  const [one, two] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  return [...one].filter((w) => two.has(w)).length / Math.max(one.size, two.size, 1);
}

/** `was` and others stood in a note together. Did `now` come from one of the others? Then it is not `was`, edited. */
export function isFromOther(together: Iterable<string>, was: string, now: string): boolean {
  const own = nearness(was, now);
  return [...together].some((p) => p !== was && (p === now || nearness(p, now) > own));
}

/** Of the paragraphs with these words, the one that stands where the `at`-th of `before` stood: between the same two, or else the nearest. */
export function twinAt<P extends { text: string }>(all: P[], text: string, before: string[], at: number): P | null {
  const beside = (i: number) => Number(all[i - 1]?.text === before[at - 1]) + Number(all[i + 1]?.text === before[at + 1]);
  const twins = all.flatMap((p, i) => (p.text === text ? [{ p, near: beside(i), far: Math.abs(i - at) }] : []));
  return twins.sort((a, b) => b.near - a.near || a.far - b.far)[0]?.p ?? null;
}

/**
 * The paragraph that this one became since `before` stood in the note, or null
 * if that is not certain. What stood there then is another paragraph, however
 * much it is like this one. `at` is its place in `before`, for words that
 * stand there twice.
 */
export function paragraphNow<P extends { text: string }>(all: P[], was: string, before: string[], at = before.indexOf(was)): P | null {
  const same = twinAt(all, was, before, at);
  if (same) return same;
  const known = new Set(before);
  const [only, ...more] = all.filter((p) => !known.has(p.text) && isEditOf(was, p.text));
  if (only) return more.length ? null : only;
  // Too short to have many words in a row in common. But between the same two paragraphs as before, it is that one.
  if (at < 0) return null;
  const [near, ...others] = all.filter((p, i) => !known.has(p.text) && all[i - 1]?.text === before[at - 1] && all[i + 1]?.text === before[at + 1] && nearness(was, p.text) >= MOST);
  return near && !others.length ? near : null;
}
