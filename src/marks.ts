// What the editor marks, computed from the Coachings and the text: a mark on
// each open note's Quote, and a badge at the start of each coached paragraph.
// No import from "obsidian" or CodeMirror, so it runs under a test.

import type { Level } from './cards';
import { anchor, currentParagraph, wholeParagraph } from './locate';
import { noteState } from './store';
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

export interface Badge {
  /** Offset of the paragraph's first character. */
  from: number;
  /** Its open notes; 0 for a paragraph that reads well. */
  count: number;
}

export function marksFor(coachings: Coaching[], doc: string, active: string | null): { marks: Mark[]; badges: Badge[] } {
  const marks: Mark[] = [];
  const badges: Badge[] = [];
  for (const c of coachings) {
    if (c.piece) continue;
    let count = 0;
    for (const n of c.notes) {
      const at = anchor(n, doc);
      if (!at) continue;
      count++;
      marks.push({ id: n.id, ...at, level: n.level, diagnosis: n.diagnosis, move: n.move, active: n.id === active });
    }
    const home = currentParagraph(doc, c.paragraph);
    // Two computers can each have coached one paragraph.
    const same = home && badges.find((b) => b.from === home.from);
    if (same) same.count += count;
    else if (home) badges.push({ from: home.from, count });
  }
  marks.sort((a, b) => a.from - b.from);
  badges.sort((a, b) => a.from - b.from);
  return { marks, badges };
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
  const open = g.notes.filter((n) => n.state === 'open').length;
  if (g.from === null) return 'This paragraph is no longer in the note.';
  if (open) return `${open} ${open === 1 ? 'note' : 'notes'}${g.isChanged ? '. Read before the text changed.' : ''}`;
  if (g.notes.length) return g.notes.length === 1 ? 'You rewrote the words of its note.' : `You rewrote the words of all ${g.notes.length} notes.`;
  if (g.isChanged) return 'Read before the text changed.';
  return g.coaching.emptied ? 'No notes left.' : 'Reads well. Nothing to note.';
}

const LEVEL_ORDER: Record<Level, number> = { idea: 0, structure: 1, line: 2 };

export interface Group {
  coaching: Coaching;
  /** Where its paragraph starts now; null when the paragraph is gone. */
  from: number | null;
  /** Its paragraph does not read as it did when it was coached. */
  isChanged: boolean;
  notes: { note: StoredNote; state: NoteState }[];
}

/**
 * The panel's order: paragraphs as they stand in the text, a vanished one
 * last. Inside one, open notes by Level (an idea note before a line note:
 * a line edit assumes the idea is settled), then done notes.
 */
export function groupsFor(coachings: Coaching[], doc: string): Group[] {
  const groups = coachings.filter((c) => !c.piece).map((coaching) => {
    const notes = coaching.notes.map((note) => ({ note, state: noteState(note, doc), at: anchor(note, doc)?.from ?? Infinity }));
    notes.sort((a, b) => Number(a.state !== 'open') - Number(b.state !== 'open') || LEVEL_ORDER[a.note.level] - LEVEL_ORDER[b.note.level] || a.at - b.at);
    const now = wholeParagraph(doc, coaching.paragraph);
    return { coaching, from: now?.from ?? null, isChanged: now !== null && now.text !== coaching.paragraph, notes: notes.map(({ note, state }) => ({ note, state })) };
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
