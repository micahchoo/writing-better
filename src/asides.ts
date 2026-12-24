// What the reader noticed and no note was written for: a smaller problem, or
// a main one whose note the gate refused twice. Until 0.7.0 both were thrown
// away, and the panel could say "Reads well" about a paragraph with a problem.
//
// An Aside is the reader's own sentence and the words it is about. It names no
// edit, and it is wrong more often than a note (ledger of 0.8.0). So the panel
// only says how many there are, and shows them when the writer asks. Nothing
// is sent for that.
//
// Its id is made of its words. So one that the writer dismissed stays away
// when the same reading comes again, here or on another computer. One that was
// only done, because its words were rewritten, is taken out of that Coaching
// alone: if the old words return and a reader stumbles again, that is news.
// Two stamps in the store's `gone` say if it is away: the later one counts, as
// with every record (merge.ts). Versions before 0.8.0 hand both on. They are
// also all that is kept of such an act: a Removal with no note in it would
// make 0.7.0 offer to bring back "0 old summaries", and lose the way back.
//
// No import from "obsidian".

import type { Level } from './cards';
import type { Claim } from './coach';
import { gate } from './gate';
import { hash } from './merge';
import type { Coaching, NoteStore, StoredNote } from './store';

export interface Aside {
  id: string;
  /** What the reader said, in the reader's words. */
  claim: string;
  quote: string;
  family: string;
  level: Level;
  /** A main problem. The model wrote no usable note on it. */
  isMain?: true;
}

/** The schema asks for four claims of 300 characters. Not every server keeps to it. */
const MOST = 8;
const LONGEST = 1000;
const LEVELS: readonly unknown[] = ['idea', 'structure', 'line'];

/** The Asides among these claims, and how many cannot be shown. The rules for a note hold: its words stand in one place, and it writes nothing for the writer. */
export function asidesOf(claims: Claim[], paragraph: string, original: (quote: string) => string | null = (q) => q): { asides: Aside[]; unshown: number } {
  const asides = new Map<string, Aside>();
  let unshown = 0;
  for (const c of claims as Partial<Record<keyof Claim, unknown>>[]) {
    const { claim, quote, family, level } = c;
    const isSound = typeof claim === 'string' && claim.trim() !== '' && claim.length <= LONGEST && typeof quote === 'string';
    const raw = isSound && gate({ source: 'own', quote, diagnosis: '', move: claim }, paragraph).ok ? original(quote) : null;
    if (!isSound || raw === null || asides.size >= MOST) {
      unshown++;
      continue;
    }
    const id = hash(JSON.stringify([paragraph, quote, claim]));
    asides.set(id, { id, claim, quote: raw, family: typeof family === 'string' ? family : '', level: LEVELS.includes(level) ? level as Level : 'line', ...(c.severity === 'primary' ? { isMain: true } : {}) });
  }
  return { asides: [...asides.values()], unshown };
}

export const isAside = (v: unknown): v is Aside => typeof v === 'object' && v !== null && ['id', 'claim', 'quote', 'family'].every((k) => typeof (v as Record<string, unknown>)[k] === 'string') && LEVELS.includes((v as Aside).level);

/** In `gone`, for what was just done and has no stamp yet: `stamp` in merge.ts gives it one. */
export const NOW = '';
const awayKey = (id: string) => `a:${id}`;
const backKey = (id: string) => `b:${id}`;

/** The two names under which an Aside can be away: everywhere, or out of this Coaching. A copy of a Coaching has the time of its original, so what was cleared stays out of it too. */
export const namesOf = (c: Coaching, a: Pick<Aside, 'id'>) => ({ everywhere: a.id, here: `${a.id}@${c.at}` });
export const isHereName = (name: string) => name.includes('@');

/** Since when it is away under this name: a stamp, or null when it is not. */
export const awaySince = ({ gone }: Pick<NoteStore, 'gone'>, name: string): string | null => (isAwayAs({ gone }, name) ? gone[awayKey(name)] ?? null : null);

export function isAwayAs({ gone }: Pick<NoteStore, 'gone'>, name: string): boolean {
  return (gone[awayKey(name)] ?? '') > (gone[backKey(name)] ?? '');
}

export function isAway(store: Pick<NoteStore, 'gone'>, c: Coaching, a: Aside): boolean {
  const { everywhere, here } = namesOf(c, a);
  return isAwayAs(store, everywhere) || isAwayAs(store, here);
}

/** `gone` after these were taken away, or brought back. */
export const withAsides = (gone: NoteStore['gone'], names: string[], to: 'away' | 'back'): NoteStore['gone'] => (names.length ? { ...gone, ...Object.fromEntries(names.map((name) => [to === 'away' ? awayKey(name) : backKey(name), NOW])) } : gone);

const notes = new WeakMap<Aside, StoredNote>();

/** An Aside in the form of a note, to be found in the text and drawn like one. The same object each time, for `anchor` remembers it. */
export function asNote(c: Coaching, a: Aside): StoredNote {
  let note = notes.get(a);
  if (!note) notes.set(a, note = { id: a.id, quote: a.quote, paragraph: c.paragraph, diagnosis: a.claim, claim: a.claim, move: '', check: '', source: '', family: a.family, level: a.level, offered: [], at: c.at });
  return note;
}
