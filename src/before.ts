// What a reader took from a paragraph before its last edit.
//
// The older line is worth showing only if it is about this paragraph. That two
// texts share a third of their words does not prove it, and neither does the
// place: a writer deletes a paragraph and writes another one there. (Rates for
// both are in the ledger of 0.7.0.) So the older words themselves must still be
// here, eight of them in a row, and at the older reading no other paragraph of
// the note had such a row in common with this one. In doubt, no line is shown.
//
// Of the older reading only the reader's line is kept, not the writer's words.
// No import from "obsidian".

import { HOLE, withoutComments } from './hidden';
import { LONG_ENOUGH, weightOf, wholeParagraph, wordsOf } from './locate';
import { coachingKey } from './merge';
import { paragraphs } from './paragraphs';
import { coachingsFor } from './store';
import type { Coaching, NoteStore } from './store';

/** The line of an earlier reading. */
export interface EarlierLine {
  says: string;
  at: number;
  /** The model that said it. */
  by?: string;
  /** The Coaching it is from. */
  key: string;
}

/** Two paragraphs became one, or two computers read one paragraph: more than one line. */
const LINES = 3;
/** The schema asks for 400 characters. Not every server keeps to it. */
const LONGEST = 1000;
/** Of the words of the shorter text, so many must be in the other one. */
const MOST = 0.5;

/** Two paragraphs of one note with so many words in a row in common are written after one pattern, as the days of a diary are. The next one will have them too. */
const FORMULA = 6;

/** A text as a reader gets it, without comments, and what the comments say. Line breaks do not count. */
function readIn(raw: string, shown = withoutComments(raw)): { text: string; hidden: string[] } {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const hidden = Array.from(shown.matchAll(new RegExp(`${HOLE}(?:[${HOLE}\\s]*${HOLE})?`, 'g')), (m) => flat(raw.slice(m.index, m.index + m[0].length)));
  return { text: flat(shown.split(HOLE).join('')), hidden };
}

/** Every row of words that is just so long. */
function rowsOf(words: string[], least = LONG_ENOUGH): Set<string> {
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

const shareAny = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

/** Is one text the other one, edited? Chance does not put the same eight words in a row in both. */
function isEditOf(older: string, now: string): boolean {
  const [a, b] = [wordsOf(older), wordsOf(now)];
  if (!shareAny(rowsOf(a), rowsOf(b))) return false;
  const [one, two] = [new Set(a), new Set(b)];
  return [...one].filter((w) => two.has(w)).length >= Math.min(one.size, two.size) * MOST;
}

/** The new Coaching with what must be kept beside it: if it can be known again, and the lines of the Coachings that it will replace. */
export function withBefore(store: NoteStore, path: string, doc: string, coaching: Coaching): Coaching {
  const words = coaching.paragraph;
  const all = paragraphs(doc);
  const at = all.find((p) => p.text === words);
  const now = readIn(words, at && withoutComments(doc).slice(at.from, at.to));
  const rows = rowsOf(wordsOf(words), FORMULA);
  const isAlone = !all.some((p) => p !== at && shareAny(rowsOf(wordsOf(p.text), FORMULA), rows));
  const lines = new Map<string, EarlierLine>();
  for (const c of coachingsFor(store, path)) {
    if (c.piece || (c.paragraph !== words && wholeParagraph(doc, c.paragraph)?.text !== words)) continue;
    const older = readIn(c.paragraph);
    // What the older reader could still read can be in this comment, and that reader's line can tell it.
    if (now.hidden.some((h) => !older.hidden.includes(h))) continue;
    if (older.text === now.text) for (const l of c.was ?? []) lines.set(l.key, l);
    else if (c.sayback.trim() && c.isAlone && isAlone && !c.isForgotten && isEditOf(older.text, now.text)) {
      const key = coachingKey(c);
      lines.set(key, { says: c.sayback.slice(0, LONGEST), at: c.at, ...(c.by === undefined ? {} : { by: c.by }), key });
    }
  }
  const was = [...lines.values()].sort((a, b) => a.at - b.at).slice(-LINES);
  return { ...coaching, isAlone, ...(was.length ? { was } : {}) };
}
