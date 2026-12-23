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
// What the writer removes is kept as a Removal, so it can be undone, and the
// notes of a deleted file wait for the file to come back. Both are saved with
// the notes: a plugin update or a crash is a restart too.
//
// Every function returns a new store and mutates nothing. No import from
// "obsidian".

import type { CoachNote } from './coach';
import type { Level } from './cards';
import { anchor, currentParagraph, paragraphHolding, wordsOf } from './locate';

export interface StoredNote extends CoachNote {
  id: string;
  /** The paragraph as it read when it was coached, or when a new Coaching of its other half left the note standing. */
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
  /** It only holds notes left over when their paragraph was split: this text itself was never coached. */
  carried?: boolean;
  /** It had notes, and the writer removed the last. Without this it would say the paragraph reads well. */
  emptied?: boolean;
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

/**
 * One act of the writer that took notes away, and all that undoing it needs.
 * To undo `replaced` is to swap: the older Coachings return and the newer ones
 * leave, kept as a Removal that is `undone`. That one is not next in line for
 * an undo, or undo would go back and forth between the two for ever.
 */
export interface Removal {
  path: string;
  at: number;
  how: 'dismissed' | 'cleared' | 'replaced' | 'undone';
  /** Each Coaching that lost something, holding only the notes it lost. */
  coachings: Coaching[];
  /** The Outcomes it logged, withdrawn by an undo. */
  logged: Outcome[];
  /** For `replaced`: the newer Coachings that took their place, and the run that made them. */
  made?: { paragraph: string; at: number }[];
  run?: number;
}

export interface NoteStore {
  byPath: Record<string, Coaching[]>;
  outcomes: Outcome[];
  /** Newest last. */
  removals: Removal[];
  /** The Coachings of deleted files, by the path each had. */
  deleted: Record<string, { at: number; coachings: Coaching[] }>;
}

/** The Outcome log keeps this many, newest last. */
const OUTCOME_LIMIT = 5000;
const REMOVAL_LIMIT = 50;
/** Removals and the notes of deleted files are kept this long. */
const KEEP_MS = 30 * 86_400_000;

export const emptyStore = (): NoteStore => ({ byPath: {}, outcomes: [], removals: [], deleted: {} });

export function coachingsFor(store: NoteStore, path: string): Coaching[] {
  return store.byPath[path] ?? [];
}

export function notesFor(store: NoteStore, path: string): StoredNote[] {
  return coachingsFor(store, path).flatMap((c) => c.notes);
}

/** True when this exact paragraph text was coached, so a sweep can skip it. */
export function isFresh(store: NoteStore, path: string, paragraph: string): boolean {
  return coachingsFor(store, path).some((c) => c.paragraph === paragraph && !c.carried);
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
  return { ...store, byPath, outcomes };
}

/**
 * Store the Coaching of one paragraph. It replaces what was said about the
 * same words: each note whose Quote is in this paragraph, and each done note
 * of a paragraph that became this one. An open note whose Quote stands
 * elsewhere stays, for its paragraph was split and nobody read that half
 * again. All that one run replaces is one Removal.
 */
export function putCoaching(store: NoteStore, path: string, doc: string, coaching: Coaching, at: number, run = at): NoteStore {
  const target = currentParagraph(doc, coaching.paragraph)?.text ?? coaching.paragraph;
  const lost: Coaching[] = [];
  const kept: Coaching[] = [];
  const left: StoredNote[] = [];
  for (const c of coachingsFor(store, path)) {
    const same = c.paragraph === coaching.paragraph || currentParagraph(doc, c.paragraph)?.text === target;
    const replaced: StoredNote[] = [];
    const stay: StoredNote[] = [];
    for (const n of c.notes) {
      const span = anchor(n, doc);
      const holds = span && paragraphHolding(doc, span.from);
      if (span ? holds === target : same) replaced.push(n);
      else if (same) left.push({ ...n, paragraph: holds ?? n.paragraph });
      else stay.push(n);
    }
    if (same || replaced.length) lost.push({ ...c, notes: replaced });
    if (!same) kept.push(replaced.length ? withNotes(c, stay) : c);
  }
  let next = [...kept.filter(isWorthKeeping), coaching];
  for (const n of left) {
    const home = next.find((c) => c.paragraph === n.paragraph);
    if (home) next = next.map((c) => (c === home ? withNotes(c, [...c.notes, n]) : c));
    else next.push({ paragraph: n.paragraph, sayback: '', job: '', at: n.at, notes: [n], carried: true });
  }
  if (!lost.length) return withPath(store, path, next);
  const made = [{ paragraph: coaching.paragraph, at: coaching.at }];
  return remove(store, path, { how: 'replaced', made, run }, next, lost, doc, at);
}

/** The Coaching with these notes in place of its own. */
function withNotes(c: Coaching, notes: StoredNote[]): Coaching {
  const { emptied: _was, ...rest } = c;
  return c.notes.length && !notes.length ? { ...rest, notes, emptied: true } : { ...rest, notes };
}

const isWorthKeeping = (c: Coaching) => c.notes.length > 0 || !c.carried;

/** Take `lost` out of the store, log it, and keep it for an undo. */
function remove(store: NoteStore, path: string, act: Pick<Removal, 'how' | 'made' | 'run'>, next: Coaching[], lost: Coaching[], doc: string, at: number): NoteStore {
  const logged = lost.flatMap((c) => c.notes.map((n) => outcomeOf(n, doc, at, act.how === 'dismissed')));
  const last = lastRemoval(store, path);
  const joined = last && act.run !== undefined && last.run === act.run ? last : null;
  const removal: Removal = joined
    ? { ...joined, at, coachings: [...joined.coachings, ...lost], logged: [...joined.logged, ...logged], made: [...(joined.made ?? []), ...(act.made ?? [])] }
    : { ...act, path, at, coachings: lost, logged };
  return keepRemoval({ ...withPath(store, path, next, logged), removals: store.removals.filter((r) => r !== joined) }, removal);
}

function keepRemoval(store: NoteStore, removal: Removal): NoteStore {
  return { ...store, removals: [...store.removals, removal].filter((r) => removal.at - r.at < KEEP_MS).slice(-REMOVAL_LIMIT) };
}

export function dismiss(store: NoteStore, path: string, id: string, doc: string, at: number): NoteStore {
  const lost: Coaching[] = [];
  const next = coachingsFor(store, path).map((c) => {
    const gone = c.notes.find((n) => n.id === id);
    if (!gone) return c;
    lost.push({ ...c, notes: [gone] });
    return withNotes(c, c.notes.filter((n) => n !== gone));
  });
  return lost.length ? remove(store, path, { how: 'dismissed' }, next.filter(isWorthKeeping), lost, doc, at) : store;
}

/** With no open note left, a Coaching has nothing to say once its paragraph is not there as it was coached. */
const isSpent = (c: Coaching, doc: string) => !doc.includes(c.paragraph) && !c.notes.some((n) => anchor(n, doc));

/** What clearing would take: each Coaching with a note whose Quote is gone, or with nothing left to say. */
export function donePart(coachings: Coaching[], doc: string): Coaching[] {
  return coachings.flatMap((c) => {
    const notes = c.notes.filter((n) => !anchor(n, doc));
    return notes.length || isSpent(c, doc) ? [{ ...c, notes }] : [];
  });
}

/** Remove the notes whose Quote is gone, and any Coaching with nothing left to say. */
export function clearDone(store: NoteStore, path: string, doc: string, at: number): NoteStore {
  const all = coachingsFor(store, path);
  const lost = donePart(all, doc);
  if (!lost.length) return store;
  const next = all.filter((c) => !isSpent(c, doc)).map((c) => (c.notes.every((n) => anchor(n, doc)) ? c : withNotes(c, c.notes.filter((n) => anchor(n, doc)))));
  return remove(store, path, { how: 'cleared' }, next.filter(isWorthKeeping), lost, doc, at);
}

/** Put a Coaching back: into the one its paragraph has now, if there is one, else as itself. */
function putBack(list: Coaching[], back: Coaching, doc: string): Coaching[] {
  const now = currentParagraph(doc, back.paragraph)?.text;
  const home = list.find((c) => c.paragraph === back.paragraph) ?? list.find((c) => c.paragraph === now);
  if (!home) return [...list, back];
  const missing = back.notes.filter((n) => !home.notes.some((m) => m.id === n.id));
  return list.map((c) => (c === home && missing.length ? withNotes(c, [...c.notes, ...missing]) : c));
}

/** The newest removal in this file, which is what an undo would bring back. */
export function lastRemoval(store: NoteStore, path: string): Removal | null {
  return store.removals.filter((r) => r.path === path && r.how !== 'undone').at(-1) ?? null;
}

/** The newer Coachings that the last undo of a replacement took out, which `redoReplacement` brings back. */
export function lastUndone(store: NoteStore, path: string): Removal | null {
  return store.removals.filter((r) => r.path === path && r.how === 'undone').at(-1) ?? null;
}

export function undoRemoval(store: NoteStore, path: string, doc: string, at = Date.now()): NoteStore {
  const last = lastRemoval(store, path);
  if (!last) return store;
  const outcomes = [...store.outcomes];
  for (const o of last.logged) {
    const i = outcomes.map((x) => x.at === o.at && x.source === o.source && x.family === o.family && x.level === o.level && x.outcome === o.outcome && x.delta === o.delta).lastIndexOf(true);
    if (i >= 0) outcomes.splice(i, 1);
  }
  const isNewer = (c: Coaching) => last.made?.some((m) => m.paragraph === c.paragraph && m.at === c.at) ?? false;
  const now = coachingsFor(store, path);
  const newer = now.filter(isNewer);
  const back = last.coachings.reduce((list, c) => putBack(list, c, doc), now.filter((c) => !isNewer(c)));
  const undone = { ...withPath(store, path, back), outcomes, removals: store.removals.filter((r) => r !== last) };
  return newer.length ? keepRemoval(undone, { path, at, how: 'undone', coachings: newer, logged: [] }) : undone;
}

/** Take the newer Coachings after all. This is a replacement again, so it can be undone again. */
export function redoReplacement(store: NoteStore, path: string, doc: string, at: number): NoteStore {
  const last = lastUndone(store, path);
  if (!last) return store;
  const without = { ...store, removals: store.removals.filter((r) => r !== last) };
  return last.coachings.reduce((s, c) => putCoaching(s, path, doc, c, at), without);
}

const QUOTE_SHOWN = 40;

function shorten(quote: string): string {
  const flat = quote.replace(/\s+/g, ' ').trim();
  if (flat.length <= QUOTE_SHOWN) return flat;
  const cut = flat.slice(0, QUOTE_SHOWN);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : QUOTE_SHOWN)}…`;
}

/** What a clearing takes, in words: "2 done notes", or the summaries when no note goes. */
export function describeDone(lost: Coaching[]): string {
  const notes = lost.reduce((n, c) => n + c.notes.length, 0);
  if (notes) return `${notes} done ${notes === 1 ? 'note' : 'notes'}`;
  return `${lost.length} old ${lost.length === 1 ? 'summary' : 'summaries'}`;
}

const counted = (n: number, kind: string) => `${n} ${kind} ${n === 1 ? 'note' : 'notes'}`;

/** What was removed, by the words the writer saw. */
export function describeRemoval(r: Removal): string {
  const [first, ...rest] = r.coachings.flatMap((c) => c.notes);
  if (r.how === 'replaced') return first ? `The new coaching replaced ${counted(rest.length + 1, 'older')}` : `The new coaching replaced ${describeDone(r.coachings)}`;
  if (!first) return `Cleared ${describeDone(r.coachings)}`;
  if (r.how === 'dismissed') return `Dismissed “${shorten(first.quote)}”`;
  return `Cleared ${describeDone(r.coachings)}: “${shorten(first.quote)}”${rest.length ? ` and ${rest.length} more` : ''}`;
}

const RETURNING: Record<Removal['how'], string> = { dismissed: '', cleared: 'cleared', replaced: 'older', undone: 'newer' };

/** The same things, named for bringing them back. */
export function describeReturn(r: Removal): string {
  const notes = r.coachings.flatMap((c) => c.notes);
  const [first] = notes;
  if (!first) return r.how === 'undone' ? describeDone(r.coachings).replace('old', 'newer') : describeDone(r.coachings);
  return r.how === 'dismissed' ? `“${shorten(first.quote)}”` : counted(notes.length, RETURNING[r.how]);
}

export function renamePath(store: NoteStore, from: string, to: string): NoteStore {
  const moved = store.byPath[from];
  const removals = store.removals.some((r) => r.path === from) ? store.removals.map((r) => (r.path === from ? { ...r, path: to } : r)) : store.removals;
  if (!moved) return removals === store.removals ? store : { ...store, removals };
  const byPath = { ...store.byPath, [to]: moved };
  delete byPath[from];
  return { ...store, byPath, removals };
}

/** The file was deleted. Its Coachings wait under its path: a sync, a git checkout or the trash can bring it back. */
export function removePath(store: NoteStore, path: string, at: number): NoteStore {
  const coachings = store.byPath[path];
  if (!coachings) return store;
  const earlier = store.deleted[path]?.coachings ?? [];
  return { ...withPath(store, path, []), deleted: { ...store.deleted, [path]: { at, coachings: [...earlier, ...coachings] } } };
}

/**
 * A file stands at this path again. The Coachings whose paragraph is in it
 * come back; the rest wait, for the file can be another one with an old name,
 * or not yet be written in full.
 */
export function restorePath(store: NoteStore, path: string, doc: string): NoteStore {
  const held = store.deleted[path];
  if (!held) return store;
  const fits = held.coachings.filter((c) => currentParagraph(doc, c.paragraph));
  if (!fits.length) return store;
  const deleted = { ...store.deleted };
  const waiting = held.coachings.filter((c) => !fits.includes(c));
  if (waiting.length) deleted[path] = { ...held, coachings: waiting };
  else delete deleted[path];
  return { ...withPath(store, path, fits.reduce((list, c) => putBack(list, c, doc), coachingsFor(store, path))), deleted };
}

/**
 * A file that has no Coachings appeared just as another was deleted: it was
 * moved outside Obsidian. If it holds most of the coached paragraphs as they
 * were, it gets a copy. The deleted file keeps its own, in case it returns.
 */
export function adoptMoved(store: NoteStore, from: string, to: string, doc: string): NoteStore {
  const held = store.deleted[from]?.coachings ?? [];
  const fits = held.filter((c) => doc.includes(c.paragraph));
  if (!fits.length || fits.length * 2 < held.length || store.byPath[to]) return store;
  return withPath(store, to, held.filter((c) => currentParagraph(doc, c.paragraph)));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isNote = (v: unknown): v is StoredNote => isObject(v) && typeof v.id === 'string' && typeof v.quote === 'string' && typeof v.paragraph === 'string';

/** The Coachings of a saved list that can be shown. One damaged entry must not take the panel down with it. */
function readable(list: unknown[]): Coaching[] {
  return list.filter((c): c is Coaching => isObject(c) && typeof c.paragraph === 'string' && Array.isArray(c.notes))
    .map((c) => ({ ...c, notes: (c.notes as unknown[]).filter(isNote) }));
}

/**
 * The store as saved. 0.1.0 kept a flat list of notes per path; each list
 * becomes one Coaching per paragraph, with no Sayback because none was kept.
 */
export function loadStore(raw: unknown, now = Date.now()): NoteStore {
  if (!isObject(raw) || !isObject(raw.byPath)) return emptyStore();
  const byPath: Record<string, Coaching[]> = {};
  for (const [path, list] of Object.entries(raw.byPath)) {
    if (!Array.isArray(list) || !list.length) continue;
    const first: unknown = list[0];
    if (isObject(first) && Array.isArray(first.notes)) {
      byPath[path] = readable(list);
      continue;
    }
    const groups = new Map<string, StoredNote[]>();
    for (const n of list.filter(isNote)) groups.set(n.paragraph, [...(groups.get(n.paragraph) ?? []), n]);
    byPath[path] = [...groups].map(([paragraph, notes]) => ({ paragraph, sayback: '', job: '', at: notes[0]?.at ?? 0, notes }));
  }
  const isKept = (v: unknown): v is Record<string, unknown> & { at: number; coachings: unknown[] } => isObject(v) && typeof v.at === 'number' && now - v.at < KEEP_MS && Array.isArray(v.coachings);
  const isRemoval = (v: unknown): v is Removal => isObject(v) && isKept(v) && typeof v.path === 'string' && Array.isArray(v.logged) && (v.made === undefined || Array.isArray(v.made));
  const removals = (Array.isArray(raw.removals) ? (raw.removals as unknown[]) : []).filter(isRemoval)
    .map((r): Removal => ({ ...r, coachings: readable(r.coachings), logged: r.logged.filter((o) => isObject(o)) }));
  const deleted: NoteStore['deleted'] = {};
  for (const [path, held] of Object.entries(isObject(raw.deleted) ? raw.deleted : {})) if (isKept(held)) deleted[path] = { at: held.at, coachings: readable(held.coachings) };
  return { byPath, outcomes: Array.isArray(raw.outcomes) ? (raw.outcomes as Outcome[]) : [], removals, deleted };
}
