// What the coach said, kept in plugin data keyed by note path. The writer's
// note is never written: the Quote is the anchor, found again in the current
// text each time a note is shown.
//
// One Coaching per paragraph coached: its Sayback, its job, its notes. A
// paragraph that reads well keeps its Coaching with no notes, so the writer
// still sees what a reader took from it.
//
// A note leaves the store in one of three ways, and each is logged as an
// Outcome (CONTEXT.md): dismissed, or replaced or cleared, which is
// `rewritten` if its Quote is gone and `left` if it is still there.
//
// Every function returns a new store and mutates nothing. No import from
// "obsidian".

import type { CoachNote } from './coach';
import type { Level } from './cards';
import { paragraphs } from './paragraphs';

export interface StoredNote extends CoachNote {
  id: string;
  /** The paragraph as it read when it was coached. */
  paragraph: string;
  at: number;
}

export interface Coaching {
  /** The paragraph as it read when it was coached. */
  paragraph: string;
  sayback: string;
  job: string;
  at: number;
  notes: StoredNote[];
}

export interface Outcome {
  at: number;
  source: string;
  family: string;
  level: Level;
  outcome: 'rewritten' | 'left' | 'dismissed';
  /** Words in the paragraph now, less words when it was coached. */
  delta: number;
}

export interface NoteStore {
  byPath: Record<string, Coaching[]>;
  outcomes: Outcome[];
}

/** The Outcome log keeps this many, newest last. */
const OUTCOME_LIMIT = 5000;
/** Share of words two texts must have in common to be one paragraph, edited. */
const SAME_PARAGRAPH = 0.3;

export const emptyStore = (): NoteStore => ({ byPath: {}, outcomes: [] });

export function coachingsFor(store: NoteStore, path: string): Coaching[] {
  return store.byPath[path] ?? [];
}

export function notesFor(store: NoteStore, path: string): StoredNote[] {
  return coachingsFor(store, path).flatMap((c) => c.notes);
}

/** True when this exact paragraph text was coached, so a sweep can skip it. */
export function isFresh(store: NoteStore, path: string, paragraph: string): boolean {
  return coachingsFor(store, path).some((c) => c.paragraph === paragraph);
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

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * The paragraph of `doc` that a coached paragraph became: itself if it is
 * still there, else the one sharing the most words with it, if enough do.
 */
export function currentParagraph(doc: string, was: string): { text: string; from: number } | null {
  const home = doc.indexOf(was);
  if (home >= 0) return { text: was, from: home };
  const before = new Set(wordsOf(was));
  let best: { text: string; from: number } | null = null;
  let bestShare = SAME_PARAGRAPH;
  for (const p of paragraphs(doc)) {
    const now = new Set(wordsOf(p.text));
    let shared = 0;
    for (const w of now) if (before.has(w)) shared++;
    const share = shared / Math.max(before.size, now.size, 1);
    if (share >= bestShare) {
      bestShare = share;
      best = { text: p.text, from: p.from };
    }
  }
  return best;
}

export type NoteState = 'open' | 'rewritten' | 'gone';

/** Open while the Quote can be found; rewritten when it went and its paragraph stayed; gone with the paragraph. */
export function noteState(note: Pick<StoredNote, 'quote' | 'paragraph'>, doc: string): NoteState {
  if (anchor(note, doc)) return 'open';
  return currentParagraph(doc, note.paragraph) ? 'rewritten' : 'gone';
}

function outcomeOf(note: StoredNote, doc: string, at: number, dismissed = false): Outcome {
  const now = currentParagraph(doc, note.paragraph);
  const delta = (now ? wordsOf(now.text).length : 0) - wordsOf(note.paragraph).length;
  const outcome = dismissed ? 'dismissed' : anchor(note, doc) ? 'left' : 'rewritten';
  return { at, source: note.source, family: note.family, level: note.level, outcome, delta };
}

function withPath(store: NoteStore, path: string, next: Coaching[], logged: Outcome[] = []): NoteStore {
  const byPath = { ...store.byPath };
  if (next.length) byPath[path] = next;
  else delete byPath[path];
  const outcomes = logged.length ? [...store.outcomes, ...logged].slice(-OUTCOME_LIMIT) : store.outcomes;
  return { byPath, outcomes };
}

/**
 * Store the Coaching of one paragraph. It replaces any earlier Coaching of the
 * same text, or of a text that has since become this paragraph; the notes it
 * replaces are logged.
 */
export function putCoaching(store: NoteStore, path: string, doc: string, coaching: Coaching, at: number): NoteStore {
  const replaced: Coaching[] = [];
  const kept = coachingsFor(store, path).filter((c) => {
    const same = c.paragraph === coaching.paragraph || currentParagraph(doc, c.paragraph)?.text === coaching.paragraph;
    if (same) replaced.push(c);
    return !same;
  });
  const logged = replaced.flatMap((c) => c.notes.map((n) => outcomeOf(n, doc, at)));
  return withPath(store, path, [...kept, coaching], logged);
}

export function dismiss(store: NoteStore, path: string, id: string, doc: string, at: number): NoteStore {
  const logged: Outcome[] = [];
  const next = coachingsFor(store, path).map((c) => {
    const gone = c.notes.find((n) => n.id === id);
    if (!gone) return c;
    logged.push(outcomeOf(gone, doc, at, true));
    return { ...c, notes: c.notes.filter((n) => n !== gone) };
  });
  return logged.length ? withPath(store, path, next, logged) : store;
}

/**
 * Remove the notes whose Quote is gone, logging each, and any Coaching left
 * with nothing to say about a paragraph that is no longer there.
 */
export function clearDone(store: NoteStore, path: string, doc: string, at: number): NoteStore {
  const logged: Outcome[] = [];
  const next: Coaching[] = [];
  for (const c of coachingsFor(store, path)) {
    const notes = c.notes.filter((n) => {
      if (anchor(n, doc)) return true;
      logged.push(outcomeOf(n, doc, at));
      return false;
    });
    if (notes.length || doc.includes(c.paragraph)) next.push({ ...c, notes });
  }
  return withPath(store, path, next, logged);
}

export function renamePath(store: NoteStore, from: string, to: string): NoteStore {
  const moved = store.byPath[from];
  if (!moved) return store;
  const byPath = { ...store.byPath, [to]: moved };
  delete byPath[from];
  return { ...store, byPath };
}

export function removePath(store: NoteStore, path: string): NoteStore {
  if (!store.byPath[path]) return store;
  return withPath(store, path, []);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The store as saved. 0.1.0 kept a flat list of notes per path; each list
 * becomes one Coaching per paragraph, with no Sayback because none was kept.
 */
export function loadStore(raw: unknown): NoteStore {
  if (!isObject(raw) || !isObject(raw.byPath)) return emptyStore();
  const byPath: Record<string, Coaching[]> = {};
  for (const [path, list] of Object.entries(raw.byPath)) {
    if (!Array.isArray(list) || !list.length) continue;
    const first: unknown = list[0];
    if (isObject(first) && Array.isArray(first.notes)) {
      byPath[path] = list as Coaching[];
      continue;
    }
    const groups = new Map<string, StoredNote[]>();
    for (const n of list as StoredNote[]) groups.set(n.paragraph, [...(groups.get(n.paragraph) ?? []), n]);
    byPath[path] = [...groups].map(([paragraph, notes]) => ({ paragraph, sayback: '', job: '', at: notes[0]?.at ?? 0, notes }));
  }
  return { byPath, outcomes: Array.isArray(raw.outcomes) ? (raw.outcomes as Outcome[]) : [] };
}
