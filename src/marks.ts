// What the editor marks, computed from the Coachings and the text: a mark on
// each open note's Quote, and a badge at the start of each coached paragraph.
// No import from "obsidian" or CodeMirror, so it runs under a test.

import type { Level } from './cards';
import type { CardPlace } from './own-cards';
import { anchor, anchorsOf, currentParagraph, wholeParagraph } from './locate';
import type { Span } from './locate';
import { asideNotes, noteState } from './store';
import type { Coaching, NoteState, PieceRecord, StoredNote } from './store';

export interface Mark {
  id: string;
  from: number;
  to: number;
  level: Level;
  diagnosis: string;
  move: string;
  active: boolean;
}

export interface ShownPlace extends CardPlace {
  at: Span | null;
  /** Its number in the note. */
  nth: number;
}

/**
 * The places of a note as its card shows them. The first that still stands
 * leads: its words and its sentence are the ones at the top, and the ones that
 * the writer can disagree with.
 */
export function placesShown(note: StoredNote, doc: string): [ShownPlace, ...ShownPlace[]] {
  const ats = anchorsOf(note, doc);
  const first = { quote: note.quote, why: note.diagnosis, at: ats[0] ?? null, nth: 0 };
  const all = [first, ...(note.also ?? []).map((p, i) => ({ ...p, at: ats[i + 1] ?? null, nth: i + 1 }))];
  const lead = all.find((p) => p.at) ?? first;
  return [lead, ...all.filter((p) => p !== lead)];
}

export interface Badge {
  /** Offset of the paragraph's first character. */
  from: number;
  /** Its open notes; 0 for a paragraph that reads well. */
  count: number;
}

/** `isOff` names the notes that were withdrawn: they get no mark and do not count. */
export function marksFor(coachings: Coaching[], doc: string, active: string | null, isOff: (id: string) => boolean = () => false): { marks: Mark[]; badges: Badge[] } {
  const marks: Mark[] = [];
  const badges: Badge[] = [];
  for (const c of coachings) {
    if (c.piece) continue;
    let count = 0;
    for (const n of c.notes) {
      if (isOff(n.id)) continue;
      const places = placesShown(n, doc);
      if (places[0].at) count++;
      for (const { at, why } of places) if (at) marks.push({ id: n.id, ...at, level: n.level, diagnosis: why, move: n.move, active: n.id === active });
    }
    const home = currentParagraph(doc, c.paragraph);
    // Two computers can each have coached one paragraph.
    const same = home && badges.find((b) => b.from === home.from);
    if (same) same.count += count;
    // Nobody read this half of a split paragraph again, so it gets no tick.
    else if (home && (c.notes.length || !c.carried)) badges.push({ from: home.from, count });
  }
  marks.sort((a, b) => a.from - b.from);
  badges.sort((a, b) => a.from - b.from);
  return { marks, badges };
}

/** Each mark on this letter, and how far just these marks go: the coach and a card can speak of the same words. */
export function marksAt<T extends { from: number; to: number }>(marks: T[], pos: number): { marks: T[]; from: number; to: number } | null {
  const holding = (at: number) => marks.filter((m) => m.from <= at && at < m.to);
  const at = holding(pos).length ? pos : pos - 1;
  const here = holding(at);
  if (!here.length) return null;
  const edges = marks.flatMap((m) => [m.from, m.to]);
  return { marks: here, from: Math.max(...edges.filter((e) => e <= at)), to: Math.min(...edges.filter((e) => e > at)) };
}

/** The mark after (1) or before (-1) the cursor, wrapping at either end. */
export function stepTo<T extends { from: number }>(marks: T[], cursor: number, dir: 1 | -1): T | null {
  if (!marks.length) return null;
  if (dir === 1) return marks.find((m) => m.from > cursor) ?? marks[0] ?? null;
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (m && m.from < cursor) return m;
  }
  return marks.at(-1) ?? null;
}

/** What a group's line says about its notes. */
export function groupStatus(g: Group): string {
  const open = g.notes.filter((n) => n.state === 'open' && !n.isOff).length;
  if (g.from === null) return 'This paragraph is no longer in the note.';
  if (open) return `${open} ${open === 1 ? 'note' : 'notes'}${g.isChanged ? '. Read before the text changed.' : ''}`;
  if (g.notes.some((n) => n.isOff)) return `No open notes${g.isChanged ? '. Read before the text changed.' : '.'}`;
  if (g.notes.length) return g.notes.length === 1 ? 'You rewrote the words of its note.' : `You rewrote the words of all ${g.notes.length} notes.`;
  if (g.isChanged) return 'Read before the text changed.';
  const { emptied, asides, unshown } = g.coaching;
  if (emptied) return 'No notes left.';
  if (g.coaching.carried) return 'Read before the text changed.';
  // Before 0.8.0 a paragraph could have more to it, and nobody kept that.
  if (!asides) return 'No notes.';
  return asides.length || unshown ? 'No main notes.' : 'Reads well. Nothing to note.';
}

const LEVEL_ORDER: Record<Level, number> = { idea: 0, structure: 1, line: 2 };

export interface Group {
  coaching: Coaching;
  /** Where its paragraph starts now; null when the paragraph is gone. */
  from: number | null;
  /** The words of its paragraph now. */
  now: string | null;
  /** Its paragraph does not read as it did when it was coached. */
  isChanged: boolean;
  /** `isOff`: the note was withdrawn. It keeps its place, for the writer is reading there. */
  notes: { note: StoredNote; state: NoteState; isOff?: true; /** For a note with more places than one. */ places?: ShownPlace[] }[];
  /** What else the reader noticed, in the same order. */
  asides: { note: StoredNote; state: NoteState }[];
}

/**
 * The panel's order: paragraphs as they stand in the text, a vanished one
 * last. Inside one, open notes by Level (an idea note before a line note:
 * a line edit assumes the idea is settled), then done notes.
 */
export function groupsFor(coachings: Coaching[], doc: string, isOff: (id: string) => boolean = () => false): Group[] {
  const groups = coachings.filter((c) => !c.piece).map((coaching) => {
    const inOrder = (all: StoredNote[]) => all.map((note) => ({ note, state: noteState(note, doc), at: anchor(note, doc)?.from ?? Infinity }))
      .sort((a, b) => Number(a.state !== 'open') - Number(b.state !== 'open') || LEVEL_ORDER[a.note.level] - LEVEL_ORDER[b.note.level] || a.at - b.at)
      .map(({ note, state }) => ({ note, state }));
    const now = wholeParagraph(doc, coaching.paragraph);
    return { coaching, from: now?.from ?? null, now: now?.text ?? null, isChanged: now !== null && now.text !== coaching.paragraph, notes: inOrder(coaching.notes).map((n) => ({ ...n, ...(isOff(n.note.id) ? { isOff: true as const } : {}), ...(n.note.also ? { places: placesShown(n.note, doc) } : {}) })), asides: inOrder(asideNotes(coaching)) };
  });
  return groups.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity));
}

/** The Coaching whose paragraph, as it stands now, holds `offset`. */
export function coachingAt(coachings: Coaching[], doc: string, offset: number): Coaching | null {
  for (const c of coachings) {
    if (c.piece) continue;
    const p = currentParagraph(doc, c.paragraph);
    if (p && offset >= p.from && offset <= p.from + p.text.length) return c;
  }
  return null;
}

export type Whole = Coaching & { piece: PieceRecord };

/** The readings of the whole piece, the newest first: two computers can each have one. */
export const wholesFor = (coachings: Coaching[]): Whole[] => coachings.filter((c): c is Whole => c.piece !== undefined).sort((a, b) => b.at - a.at);
