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
