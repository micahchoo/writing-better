// Notes live in plugin data, keyed by note path. The writer's note is never
// written: the Quote is the anchor, found again in the current text each time
// the note is shown. A note whose Quote is gone is shown as stale, not moved.
//
// Every function returns a new store and mutates nothing. No import from
// "obsidian".

import type { CoachNote } from './coach';

export interface StoredNote extends CoachNote {
  id: string;
  /** The paragraph as it read when it was coached. */
  paragraph: string;
  at: number;
}

export interface NoteStore {
  byPath: Record<string, StoredNote[]>;
}

export const emptyStore = (): NoteStore => ({ byPath: {} });

export function notesFor(store: NoteStore, path: string): StoredNote[] {
  return store.byPath[path] ?? [];
}

function all(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * Where the note's Quote is in `doc` now. Inside its original paragraph if
 * that paragraph is still there; otherwise anywhere, if it occurs once.
 */
export function anchor(note: Pick<StoredNote, 'quote' | 'paragraph'>, doc: string): { from: number; to: number } | null {
  const home = doc.indexOf(note.paragraph);
  if (home >= 0) {
    const inside = note.paragraph.indexOf(note.quote);
    if (inside >= 0) return { from: home + inside, to: home + inside + note.quote.length };
  }
  const hits = all(doc, note.quote);
  const [only] = hits;
  return hits.length === 1 && only !== undefined ? { from: only, to: only + note.quote.length } : null;
}

/**
 * Store the notes for one coached paragraph, replacing any earlier notes that
 * were made on it: those from the same paragraph text, or anchored inside it now.
 */
export function putParagraph(store: NoteStore, path: string, doc: string, paragraph: string, notes: StoredNote[]): NoteStore {
  const start = doc.indexOf(paragraph);
  const end = start + paragraph.length;
  const kept = notesFor(store, path).filter((n) => {
    if (n.paragraph === paragraph) return false;
    const at = start >= 0 ? anchor(n, doc) : null;
    return !(at && at.from >= start && at.to <= end);
  });
  const next = [...kept, ...notes];
  const byPath = { ...store.byPath };
  if (next.length) byPath[path] = next;
  else delete byPath[path];
  return { byPath };
}

export function dismiss(store: NoteStore, path: string, id: string): NoteStore {
  const next = notesFor(store, path).filter((n) => n.id !== id);
  const byPath = { ...store.byPath };
  if (next.length) byPath[path] = next;
  else delete byPath[path];
  return { byPath };
}

export function renamePath(store: NoteStore, from: string, to: string): NoteStore {
  const moved = store.byPath[from];
  if (!moved) return store;
  const byPath = { ...store.byPath, [to]: moved };
  delete byPath[from];
  return { byPath };
}

export function removePath(store: NoteStore, path: string): NoteStore {
  if (!store.byPath[path]) return store;
  const byPath = { ...store.byPath };
  delete byPath[path];
  return { byPath };
}
