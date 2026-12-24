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
import { wholeParagraph, wordsOf } from './locate';
import { coachingKey } from './merge';
import { paragraphs } from './paragraphs';
import { FORMULA, isEditOf, rowsOf, shareAny } from './same-text';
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
/** A text as a reader gets it, without comments, and what the comments say. Line breaks do not count. */
function readIn(raw: string, shown = withoutComments(raw)): { text: string; hidden: string[] } {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const hidden = Array.from(shown.matchAll(new RegExp(`${HOLE}(?:[${HOLE}\\s]*${HOLE})?`, 'g')), (m) => flat(raw.slice(m.index, m.index + m[0].length)));
  return { text: flat(shown.split(HOLE).join('')), hidden };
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
