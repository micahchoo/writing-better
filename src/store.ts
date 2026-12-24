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
// `rewritten` if its Quote is gone and `left` if it is still there. One that
// was withdrawn after an Objection is `withdrawn`, whichever way it goes.
//
// What the writer removes is kept as a Removal, so it can be undone, and the
// notes of a deleted file wait for the file to come back. Both are saved with
// the notes: a plugin update or a crash is a restart too.
//
// A path is not the name of a file for ever. When a file is renamed, a new one
// can take its old path. So what stands under a path also says after which
// move from that path it came (`after`). What came before a move belongs to
// the file that went; what came after it, to the file that has the path now.
//
// Every function returns a new store and mutates nothing. None of them stamps
// anything: `stamp` in merge.ts compares the store before an act with the one
// after. No import from "obsidian".

import { NOW, asNote, awaySince, isAside, isAway, isAwayAs, isHereName, namesOf, withAsides } from './asides';
import type { Aside } from './asides';
import type { EarlierLine } from './before';
import type { CoachNote } from './coach';
import type { Level } from './cards';
import { anchor, anchorsOf, currentParagraph, paragraphHolding, wholeParagraph, wordsOf } from './locate';
import { REMOVAL_LIMIT, coachingKey, hash, isMarked, isStamp, nextStamp, timeOf } from './merge';
import { isObjection, rootOf } from './objection';
import type { Objection } from './objection';
import { cardOfKind } from './own-cards';
import type { CardPlace } from './own-cards';
import type { Skipped } from './piece';
import { FORGOTTEN, Looked, isKept, isTrace, pastTraces, traceOf } from './traces';
import type { Evidence, Trace } from './traces';

/** When a record came to be and when it last changed: see merge.ts. */
interface Stamped {
  v?: string;
  w?: string;
}

export interface StoredNote extends CoachNote, Stamped {
  id: string;
  /** The paragraph as it read when it was coached, or when a new Coaching of its other half left the note standing. */
  paragraph: string;
  at: number;
  /** What its record says of its Coaching and file, where a merge had to put it elsewhere. */
  home?: { in?: string; path?: string; after?: string };
}

/** What a reading of the whole piece keeps: what a reader took from each part. */
export interface PieceRecord {
  words: number;
  /** What was not read, by kind. */
  skipped: Partial<Record<Skipped, number>>;
  /** The prose as it was read: see `Piece.mark`. */
  mark: string;
  /** `says` is null for a part that was not read. `opening`: its first words, to find it by. */
  parts: { says: string | null; opening: string; person?: string; tense?: string }[];
}

export interface Coaching extends Stamped {
  /** The paragraph as it read when it was coached. Empty for a reading of the whole piece. */
  paragraph: string;
  piece?: PieceRecord;
  sayback: string;
  job: string;
  at: number;
  notes: StoredNote[];
  /** It only holds notes left over when their paragraph was split: this text itself was never coached. */
  carried?: boolean;
  /** It had notes, and the writer removed the last. Without this it would say the paragraph reads well. */
  emptied?: boolean;
  /** Names the computer that made it. Absent before 0.4.0: see `coachingKey`. A copy ends in `~` and where it was left. */
  id?: string;
  /** When its file was deleted. */
  held?: number;
  /** Not a Coaching of its own: it shows notes whose Coaching another computer removed. */
  stray?: boolean;
  /** The last move away from its path that was known when it came there. */
  after?: string;
  /** The model that read it. Absent before 0.7.0, as are the next three. */
  by?: string;
  /** No other paragraph of the note had a row of words in common with it then: see before.ts. */
  isAlone?: boolean;
  /** The writer removed its line from below a newer one. */
  isForgotten?: boolean;
  /** What a reader took from it before its last edit, oldest first. */
  was?: EarlierLine[];
  /** What else the reader noticed. Absent before 0.8.0, and then nobody knows if there was more. `gone` says which ones the writer took away; their words stay here as long as an undo can want them. */
  asides?: Aside[];
  /** How many more things that cannot be shown. */
  unshown?: number;
  /** A code for the writer's own cards that it was checked against. Absent when there were none, and before 0.11.0. */
  cards?: string;
}

export interface Outcome extends Stamped {
  /** The note it is about. A note has one Outcome, however many computers saw it go. Absent before 0.4.0. */
  note?: string;
  at: number;
  source: string;
  family: string;
  level: Level;
  /** Until 0.8.0 a note whose words were rewritten is `dismissed` too, if the writer took it away by itself. */
  outcome: 'rewritten' | 'left' | 'dismissed' | 'withdrawn';
  /** Words in the paragraph now, less words when it was coached. */
  delta: number;
  /** Where the writer rewrote the words, if that is sure. Absent before 0.9.0. */
  trace?: Trace;
}

/**
 * One act of the writer that took notes away, and all that undoing it needs.
 * To undo `replaced` is to swap: the older Coachings return and the newer ones
 * leave, kept as a Removal that is `undone`. That one is not next in line for
 * an undo, or undo would go back and forth between the two for ever.
 */
export interface Removal extends Stamped {
  id?: string;
  path: string;
  /** As in a Coaching. */
  after?: string;
  at: number;
  how: 'dismissed' | 'cleared' | 'replaced' | 'undone';
  /** Each Coaching that lost something, holding only the notes it lost. */
  coachings: Coaching[];
  /** The Outcomes it logged, withdrawn by an undo. */
  logged: Outcome[];
  /** For `replaced`: the newer Coachings that took their place, and the run that made them. */
  made?: { paragraph: string; at: number }[];
  run?: number;
  /** The Asides it took away, by the names in `gone`: see asides.ts. An act that took only Asides is not saved as a Removal: `asideActs` finds it. */
  asides?: { name: string; quote: string }[];
}

/** A file went from one path to another, or a folder with all that is in it. */
export interface Move {
  from: string;
  to: string;
  folder?: true;
  /** When: the stamp, which also names the move. Absent until `stamp` gives it. */
  v?: string;
  /** The last move away from `to` before this one. */
  into?: string;
}

export interface NoteStore {
  byPath: Record<string, Coaching[]>;
  outcomes: Outcome[];
  /** Newest last. */
  removals: Removal[];
  /** The Coachings of deleted files, by the path each had. */
  deleted: Record<string, { at: number; coachings: Coaching[] }>;
  /** The stamp of each record that was removed, by its key: see merge.ts. */
  gone: Record<string, string>;
  /** Oldest first. Another computer can still have notes for an old path. */
  moved: Move[];
  /** What the writer said against notes, and what came of it: one for each note, the last. Absent when there is none, and before 0.10.0. */
  objections?: Objection[];
}

/** The Outcome log keeps this many, newest last. */
export const OUTCOME_LIMIT = 5000;
/** Removals and the notes of deleted files are kept this long. */
const KEEP_MS = 30 * 86_400_000;
/**
 * How many removed notes and Coachings are remembered, how many other removed
 * records, and how many moves. A count and not a time: a computer whose clock
 * is wrong would forget too early, and then show what was removed. Ten
 * thousand is some years of hard use.
 */
const GONE_LIMIT = 10_000;
const MOVE_LIMIT = 1000;

export const emptyStore = (): NoteStore => ({ byPath: {}, outcomes: [], removals: [], deleted: {}, gone: {}, moved: [] });

interface Step {
  to: string;
  v: string;
  into: string | undefined;
}

const movesByPath = new WeakMap<Move[], { files: Map<string, Move[]>; folders: Map<string, Move[]> }>();

/** The moves that took a file away from this path, oldest first: its own, and those of the folders it was in. */
function stepsFrom(store: NoteStore, path: string): Step[] {
  let known = movesByPath.get(store.moved);
  if (!known) {
    known = { files: new Map(), folders: new Map() };
    for (const m of store.moved) {
      const map = m.folder ? known.folders : known.files;
      map.set(m.from, [...(map.get(m.from) ?? []), m]);
    }
    movesByPath.set(store.moved, known);
  }
  const steps: Step[] = [];
  const add = (all: Move[] | undefined, rest: string) => {
    for (const m of all ?? []) if (m.v !== undefined) steps.push({ to: m.to + rest, v: m.v, into: m.into });
  };
  add(known.files.get(path), '');
  if (known.folders.size) for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) add(known.folders.get(path.slice(0, i)), path.slice(i));
  return steps.sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0));
}

/** The last move away from a path. Who comes there now comes after it. */
const lastMove = (store: NoteStore, path: string): string | undefined => stepsFrom(store, path).at(-1)?.v;

/** The same thing, come to its path after that move. */
function placed<T extends Coaching | Removal | Trace>(x: T, after: string | undefined): T {
  if (x.after === after) return x;
  const { after: _was, ...rest } = x;
  return (after === undefined ? rest : { ...rest, after }) as T;
}

export function coachingsFor(store: NoteStore, path: string): Coaching[] {
  const all = store.byPath[path] ?? [];
  // Two computers can each take one of its notes, and then none of them saw it empty.
  return all.every(isWorthKeeping) ? all : all.filter(isWorthKeeping);
}

/** A Coaching without these Asides. */
function lessAsides(c: Coaching, isOut: (a: Aside) => boolean): Coaching {
  return c.asides?.some(isOut) ? { ...c, asides: c.asides.filter((a) => !isOut(a)), ...(c.notes.length ? {} : { emptied: true }) } : c;
}

const lessAway = (store: NoteStore, c: Coaching) => lessAsides(c, (a) => isAway(store, c, a));

/** The same as the writer sees them: without the Asides that were taken away. */
export function coachingsShown(store: NoteStore, path: string): Coaching[] {
  const all = coachingsFor(store, path);
  const shown = all.map((c) => lessAway(store, c));
  return shown.every((c, i) => c === all[i]) ? all : shown.filter(isWorthKeeping);
}

export function notesFor(store: NoteStore, path: string): StoredNote[] {
  return coachingsFor(store, path).flatMap((c) => c.notes);
}

export const countNotes = (store: NoteStore) => Object.keys(store.byPath).reduce((n, path) => n + notesFor(store, path).length, 0);

/** True when this exact paragraph text was coached, and checked against these cards if there are any, so a sweep can skip it. */
export function isFresh(store: NoteStore, path: string, paragraph: string, cards?: string): boolean {
  return coachingsFor(store, path).some((c) => c.paragraph === paragraph && !c.carried && (cards === undefined || c.cards === cards));
}

const objectionsByNote = new WeakMap<Objection[], Map<string, Objection>>();

/** What the writer said last against this note, and the answer. */
export function objectionTo(store: Pick<NoteStore, 'objections'>, noteId: string): Objection | null {
  if (!store.objections) return null;
  let known = objectionsByNote.get(store.objections);
  if (!known) objectionsByNote.set(store.objections, known = new Map(store.objections.map((o) => [o.note, o])));
  return known.get(rootOf(noteId)) ?? null;
}

export const isWithdrawn = (store: Pick<NoteStore, 'objections'>, noteId: string): boolean => objectionTo(store, noteId)?.verdict === 'withdrawn';

const lessObjection = (store: NoteStore, note: string): NoteStore => {
  const { objections, ...rest } = store;
  const others = objections?.filter((o) => o.note !== note) ?? [];
  return others.length ? { ...rest, objections: others } : rest;
};

/** Keep what the writer said and what was answered, in place of what was there for this note. The note can have gone meanwhile: an undo brings both back. */
export function putObjection(store: NoteStore, objection: Objection): NoteStore {
  return { ...store, objections: [...(lessObjection(store, objection.note).objections ?? []), objection] };
}

/** The writer takes the exchange away. The note stands as it did before. */
export const removeObjection = (store: NoteStore, noteId: string): NoteStore => (objectionTo(store, noteId) ? lessObjection(store, rootOf(noteId)) : store);

/** Each note that stands, waits for its file, or can come back by an undo. */
function* notesAnywhere(store: NoteStore): Generator<StoredNote> {
  for (const all of Object.values(store.byPath)) for (const c of all) yield* c.notes;
  for (const { coachings } of Object.values(store.deleted)) for (const c of coachings) yield* c.notes;
  for (const r of store.removals) for (const c of r.coachings) yield* c.notes;
}

/**
 * The store without the Objections to notes that nobody can see again. Nobody
 * took them away, so they leave no trace. One whose note is not known here at
 * all can be early: its note is in a file that comes later. It waits as long
 * as a removed note does.
 */
function lessOrphans(store: NoteStore, now: number): NoteStore {
  if (!store.objections) return store;
  const known = new Set<string>();
  for (const n of notesAnywhere(store)) known.add(rootOf(n.id));
  const objections = store.objections.filter((o) => known.has(o.note) || (store.gone[`n:${o.note}`] === undefined && now - o.at < KEEP_MS));
  if (objections.length === store.objections.length) return store;
  const { objections: _old, ...rest } = store;
  return objections.length ? { ...rest, objections } : rest;
}

export type NoteState = 'open' | 'rewritten' | 'gone';

/** Open while the Quote can be found; rewritten when it went and its paragraph stayed; gone with the paragraph. */
export function noteState(note: Pick<StoredNote, 'quote' | 'paragraph'>, doc: string): NoteState {
  if (anchor(note, doc)) return 'open';
  return currentParagraph(doc, note.paragraph) ? 'rewritten' : 'gone';
}

function outcomeOf(note: StoredNote, doc: string, at: number, dismissed: boolean, withdrawn: boolean): Outcome {
  const now = currentParagraph(doc, note.paragraph);
  const delta = (now ? wordsOf(now.text).length : 0) - wordsOf(note.paragraph).length;
  const outcome = withdrawn ? 'withdrawn' : !anchor(note, doc) ? 'rewritten' : dismissed ? 'dismissed' : 'left';
  return { note: note.id, at, source: note.source, family: note.family, level: note.level, outcome, delta };
}

function withPath(store: NoteStore, path: string, next: Coaching[], logged: Outcome[] = []): NoteStore {
  const byPath = { ...store.byPath };
  if (next.length) byPath[path] = next;
  else delete byPath[path];
  const again = new Set(logged.map((o) => o.note));
  const outcomes = logged.length ? [...store.outcomes.filter((o) => o.note === undefined || !again.has(o.note)), ...logged].slice(-OUTCOME_LIMIT) : store.outcomes;
  return { ...store, byPath, outcomes };
}

const placesIn = (n: StoredNote) => 1 + (n.also?.length ?? 0);

/** The note without some of its places, in the paragraph that the others stand in. The first that is left leads. */
function lessPlaces(n: StoredNote, isOut: (i: number) => boolean, paragraph: string): StoredNote {
  const [first, ...others] = [{ quote: n.quote, why: n.diagnosis }, ...(n.also ?? [])].filter((_, i) => !isOut(i));
  if (!first) return n;
  const { also: _was, ...rest } = n;
  return { ...rest, paragraph, quote: first.quote, diagnosis: first.why, claim: first.why || (cardOfKind(n.family) ?? n.claim), ...(others.length ? { also: others } : {}) };
}

/**
 * Store the Coaching of one paragraph. It replaces what was said about the
 * same words: each note whose Quote is in this paragraph, and each done note
 * of a paragraph that became this one. An open note whose Quote stands
 * elsewhere stays, for its paragraph was split and nobody read that half
 * again. The same holds for Asides. All that one run replaces is one Removal.
 *
 * A note with more places than one can stand in both halves. A place goes when
 * the paragraph that holds it was coached after the note was made, and the
 * note goes with its last place that stands.
 */
export function putCoaching(store: NoteStore, path: string, doc: string, said: Coaching, at: number, run = at): NoteStore {
  const coaching = lessForgotten(store, said, at);
  const target = wholeParagraph(doc, coaching.paragraph)?.text ?? coaching.paragraph;
  const lost: Coaching[] = [];
  const kept: Coaching[] = [];
  const left: { paragraph: string; at: number; notes: StoredNote[]; asides: Aside[] }[] = [];
  const asides: NonNullable<Removal['asides']> = [];
  const all = coachingsFor(store, path);
  const isCoachedSince = (p: string, at: number, quote: string) => all.some((c) => !c.piece && !c.carried && c.at > at && c.paragraph.includes(quote) && wholeParagraph(doc, c.paragraph)?.text === p);
  for (const c of all) {
    if (c.piece) {
      kept.push(c);
      continue;
    }
    const same = c.paragraph === coaching.paragraph || wholeParagraph(doc, c.paragraph)?.text === target;
    const replaced: StoredNote[] = [];
    const shortened: StoredNote[] = [];
    const stay: StoredNote[] = [];
    for (const n of c.notes) {
      const quotes = [n, ...(n.also ?? [])].map((p) => p.quote);
      const places = anchorsOf(n, doc).map((at, i) => at && { holds: paragraphHolding(doc, at.from), quote: quotes[i] ?? '' });
      const isHere = places.some((p) => p?.holds === target);
      const isRead = (p: { holds: string | null; quote: string } | null | undefined) => !!p && (p.holds === target || (isHere && p.holds !== null && isCoachedSince(p.holds, n.at, p.quote)));
      const open = places.flatMap((p) => (p && !isRead(p) ? [p] : []));
      const [first] = open;
      if (!first) {
        (same || isHere ? replaced : stay).push(n);
        continue;
      }
      const home = first.holds ?? n.paragraph;
      const paragraph = open.some((p) => p.holds !== first.holds) ? n.paragraph : home;
      const rest = isHere ? lessPlaces(n, (i) => isRead(places[i]), paragraph) : n;
      if (isHere) shortened.push(n);
      if (same) left.push({ paragraph: home, at: n.at, notes: [{ ...rest, paragraph }], asides: [] });
      else stay.push(rest);
    }
    const standing = (lessAway(store, c).asides ?? []).flatMap((a) => {
      const span = anchor(asNote(c, a), doc);
      const holds = span && paragraphHolding(doc, span.from);
      return holds ? [{ a, holds }] : [];
    });
    const elsewhere = same ? standing.filter((s) => s.holds !== target) : [];
    left.push(...elsewhere.map(({ a, holds }) => ({ paragraph: holds, at: c.at, notes: [], asides: [{ ...a }] })));
    // A Coaching by 0.7.0 does not say what else there was, so it answers for no Aside.
    const answered = same || !coaching.asides ? [] : standing.filter((s) => s.holds === target);
    asides.push(...answered.map(({ a }) => ({ name: namesOf(c, a).here, quote: a.quote })));
    // As with the notes, only what it lost: an undo must not give back what stands in the other half.
    const taken = same ? c.asides?.filter((a) => !elsewhere.some((s) => s.a === a)) : c.asides?.filter((a) => answered.some((s) => s.a.id === a.id));
    const less = [...replaced, ...shortened];
    if (same || less.length || answered.length) lost.push({ ...c, notes: less, ...(taken ? { asides: taken } : {}) });
    if (!same) kept.push(less.length ? withNotes(c, stay) : c);
  }
  const after = lastMove(store, path);
  let next = [...kept.filter(isWorthKeeping), placed(coaching, after)];
  for (const l of left) {
    const home = next.find((c) => c.paragraph === l.paragraph);
    if (home) next = next.map((c) => (c === home ? joined(c, l.notes, l.asides) : c));
    else next.push(placed<Coaching>({ paragraph: l.paragraph, sayback: '', job: '', at: l.at, notes: l.notes, ...(l.asides.length ? { asides: l.asides } : {}), carried: true }, after));
  }
  if (!lost.length) return withPath(store, path, next);
  const made = [{ paragraph: coaching.paragraph, at: coaching.at }];
  return remove(store, path, { how: 'replaced', made, run, ...(asides.length ? { asides } : {}) }, next, lost, doc, at);
}

/** Store a reading of the whole piece. It replaces the ones before it, as one Removal. */
export function putReading(store: NoteStore, path: string, doc: string, reading: Coaching, at: number, run = at): NoteStore {
  const all = coachingsFor(store, path);
  const lost = all.filter((c) => c.piece);
  const next = [...all.filter((c) => !c.piece), placed(reading, lastMove(store, path))];
  if (!lost.length) return withPath(store, path, next);
  return remove(store, path, { how: 'replaced', made: [{ paragraph: '', at: reading.at }], run }, next, lost, doc, at);
}

/** Take a reading of the whole piece away. */
export function dismissReading(store: NoteStore, path: string, key: string, doc: string, at: number): NoteStore {
  const all = coachingsFor(store, path);
  const lost = all.filter((c) => c.piece && coachingKey(c) === key);
  return lost.length ? remove(store, path, { how: 'dismissed' }, all.filter((c) => !lost.includes(c)), lost, doc, at) : store;
}

/** Take the lines from before the edit away for good, also where an undo would find them. The older Coachings stay for their undo, but give no such line again. */
export function forgetBefore(store: NoteStore, path: string, key: string): NoteStore {
  const here = store.byPath[path] ?? [];
  const keys = new Set(here.find((c) => coachingKey(c) === key)?.was?.map((l) => l.key));
  if (!keys.size) return store;
  const isIt = (c: Coaching) => keys.has(coachingKey(c));
  const isIn = (c: Coaching) => c.was?.some((l) => keys.has(l.key)) ?? false;
  const less = (list: Coaching[]) => list.map((c) => {
    if (!isIn(c) && !isIt(c)) return c;
    const { was, ...rest } = c;
    const others = was?.filter((l) => !keys.has(l.key)) ?? [];
    return { ...rest, ...(others.length ? { was: others } : {}), ...(isIt(c) ? { isForgotten: true } : {}) };
  });
  const removals = store.removals.map((r) => (r.path === path && r.coachings.some((c) => isIn(c) || isIt(c)) ? { ...r, coachings: less(r.coachings) } : r));
  return { ...store, byPath: { ...store.byPath, [path]: less(here) }, removals };
}

/** The Coaching with these notes in place of its own. */
function withNotes(c: Coaching, notes: StoredNote[]): Coaching {
  const { emptied: _was, ...rest } = c;
  return c.notes.length && !notes.length ? { ...rest, notes, emptied: true } : { ...rest, notes };
}

/** The Coaching with these too, less what it has. */
function joined(c: Coaching, notes: StoredNote[], asides: Aside[] = []): Coaching {
  const more = asides.filter((a) => !c.asides?.some((b) => b.id === a.id));
  const all = notes.length ? withNotes(c, [...c.notes, ...notes]) : c;
  return more.length ? { ...all, asides: [...(c.asides ?? []), ...more] } : all;
}

const isWorthKeeping = (c: Coaching) => c.notes.length > 0 || !c.carried || !!c.asides?.length;

/** Take `lost` out of the store, log it, and keep it for an undo. */
function remove(store: NoteStore, path: string, act: Pick<Removal, 'how' | 'made' | 'run' | 'asides'>, next: Coaching[], lost: Coaching[], doc: string, at: number): NoteStore {
  const look = new Looked(doc);
  const after = lastMove(store, path);
  // A note that only lost a place has not gone.
  const standing = new Set(next.flatMap((c) => c.notes.map((n) => n.id)));
  const both = lost.flatMap((c) => c.notes.filter((n) => !standing.has(n.id)).map((n) => {
    const outcome = outcomeOf(n, doc, at, act.how === 'dismissed', isWithdrawn(store, n.id));
    const trace = outcome.outcome === 'rewritten' && isKept(store, n.at, at) ? traceOf(path, after, look, c, n) : null;
    return { outcome, traced: trace ? { ...outcome, trace } : outcome };
  }));
  const logged = both.map((o) => o.outcome);
  const last = lastRemoval(store, path);
  const sameRun = last && act.run !== undefined && last.run === act.run ? last : null;
  const asides = [...(sameRun?.asides ?? []), ...(act.asides ?? [])];
  const removal: Removal = sameRun
    ? { ...sameRun, at, coachings: [...sameRun.coachings, ...lost], logged: [...sameRun.logged, ...logged], made: [...(sameRun.made ?? []), ...(act.made ?? [])], ...(asides.length ? { asides } : {}) }
    : placed<Removal>({ ...act, path, at, coachings: lost, logged }, after);
  const gone = withAsides(store.gone, act.asides?.map((a) => a.name) ?? [], 'away');
  return keepRemoval({ ...withPath(store, path, next, both.map((o) => o.traced)), gone, removals: store.removals.filter((r) => r !== sameRun) }, removal);
}

function keepRemoval(store: NoteStore, removal: Removal): NoteStore {
  return { ...store, removals: [...store.removals, removal].slice(-REMOVAL_LIMIT) };
}

/** Take a note away, or an Aside. */
export function dismiss(store: NoteStore, path: string, id: string, doc: string, at: number): NoteStore {
  const lost: Coaching[] = [];
  const next = coachingsFor(store, path).map((c) => {
    const gone = c.notes.find((n) => n.id === id);
    if (!gone) return c;
    lost.push({ ...c, notes: [gone] });
    return withNotes(c, c.notes.filter((n) => n !== gone));
  });
  if (lost.length) return remove(store, path, { how: 'dismissed' }, next.filter(isWorthKeeping), lost, doc, at);
  // Two computers can each have a reading that says it.
  const asides = coachingsShown(store, path).flatMap((c) => (c.asides ?? []).filter((a) => a.id === id).map((a) => ({ name: anchor(asNote(c, a), doc) ? a.id : namesOf(c, a).here, quote: a.quote })));
  const each = asides.filter((a, i) => asides.findIndex((b) => b.name === a.name) === i);
  return each.length ? { ...store, gone: withAsides(store.gone, each.map((a) => a.name), 'away') } : store;
}

/** With no open note left, a Coaching has nothing to say once its paragraph is not there as it was coached. */
const isSaid = (c: Coaching, doc: string) => !c.piece && !doc.includes(c.paragraph) && ![...c.notes, ...asideNotes(c)].some((n) => anchor(n, doc));

/** Its Asides in the form of notes. */
export const asideNotes = (c: Coaching): StoredNote[] => c.asides?.map((a) => asNote(c, a)) ?? [];

/** What clearing would take of what the writer sees: each Coaching with a note or an Aside whose Quote is gone, or with nothing left to say. */
export function donePart(shown: Coaching[], doc: string): Coaching[] {
  return shown.flatMap((c) => {
    const notes = c.notes.filter((n) => !anchor(n, doc));
    // Those of a Coaching that goes go with it, and come back with it.
    const asides = c.asides?.filter((a) => !isSaid(c, doc) && !anchor(asNote(c, a), doc));
    return notes.length || asides?.length || isSaid(c, doc) ? [{ ...c, notes, ...(asides ? { asides } : {}) }] : [];
  });
}

/** Remove the notes whose Quote is gone, and any Coaching with nothing left to say. */
export function clearDone(store: NoteStore, path: string, doc: string, at: number): NoteStore {
  const all = coachingsFor(store, path);
  // One that was dismissed must not hold its Coaching here.
  const said = new Set(all.filter((c) => isSaid(lessAway(store, c), doc)));
  const asides = donePart(coachingsShown(store, path), doc).flatMap((c) => (c.asides ?? []).map((a) => ({ name: namesOf(c, a).here, quote: a.quote })));
  const lost = all.map((c) => ({ was: c, less: { ...c, notes: c.notes.filter((n) => !anchor(n, doc)) } })).filter(({ was, less }) => less.notes.length || said.has(was)).map(({ less }) => less);
  if (!lost.length) return asides.length ? { ...store, gone: withAsides(store.gone, asides.map((a) => a.name), 'away') } : store;
  const next = all.filter((c) => !said.has(c)).map((c) => (c.notes.every((n) => anchor(n, doc)) ? c : withNotes(c, c.notes.filter((n) => anchor(n, doc)))));
  return remove(store, path, { how: 'cleared', ...(asides.length ? { asides } : {}) }, next.filter(isWorthKeeping), lost, doc, at);
}

/** Put a Coaching back: into the one its paragraph has now, if there is one, else as itself. `taken` names the Asides that the undone act took. */
function putBack(store: NoteStore, list: Coaching[], back: Coaching, doc: string, taken: ReadonlySet<string> = new Set()): Coaching[] {
  const now = currentParagraph(doc, back.paragraph)?.text;
  const home = back.piece ? list.find((c) => coachingKey(c) === coachingKey(back)) : list.find((c) => c.paragraph === back.paragraph) ?? list.find((c) => c.paragraph === now);
  if (!home) return [...list, back];
  const missing = back.notes.filter((n) => !home.notes.some((m) => m.id === n.id));
  // What stands in the other half of a split paragraph stays there. Another reading does not get what was cleared from this one, unless this act cleared it.
  // What was dismissed comes too: its name keeps it away until that is undone.
  const isElsewhere = (a: Aside) => list.some((c) => c !== home && c.asides?.some((b) => b.id === a.id && !isAway(store, c, b)));
  const isWanted = (a: Aside) => coachingKey(home) === coachingKey(back) || taken.has(namesOf(back, a).here) || !isAwayAs(store, namesOf(back, a).here);
  const asides = back.asides?.filter((a) => isWanted(a) && !isElsewhere(a)).map((a) => ({ ...a }));
  return list.map((c) => (c === home ? joined(c, missing, asides) : c));
}

/** The Coachings of all other paths, also of deleted files. */
const elsewhereThan = (store: NoteStore, path: string): Coaching[] =>
  [...Object.entries(store.byPath), ...Object.entries(store.deleted).map(([p, d]) => [p, d.coachings] as const)].flatMap(([p, all]) => (p === path ? [] : all));

/**
 * What a Removal gives back, with `store` ready to take it. A Coaching stands
 * in one place only. If this one waits here for its file, all of it comes. If
 * it went to another file meanwhile, what comes back here is a new one.
 */
function giveBack(store: NoteStore, path: string, lost: Coaching[], after: string | undefined): { store: NoteStore; back: Coaching[] } {
  const others = elsewhereThan(store, path);
  const elsewhere = new Set(others.map(coachingKey));
  const standing = new Set(others.flatMap((c) => c.notes.map((n) => n.id)));
  const held = store.deleted[path]?.coachings ?? [];
  const keys = new Set(lost.map(coachingKey));
  const back = lost.map((c) => {
    const key = coachingKey(c);
    const { held: _held, ...waiting } = held.find((h) => coachingKey(h) === key) ?? { ...c, notes: [] };
    const all = { ...waiting, notes: [...c.notes.filter((n) => !standing.has(n.id)), ...waiting.notes.filter((n) => !c.notes.some((m) => m.id === n.id))] };
    return placed(elsewhere.has(key) ? { ...all, id: `${key}.${hash(path)}` } : all, after);
  });
  const isWaiting = held.some((h) => keys.has(coachingKey(h)));
  return { store: isWaiting ? { ...store, deleted: withHeld(store.deleted, path, held.filter((h) => !keys.has(coachingKey(h)))) } : store, back };
}

/** Two computers can remove the same note. When one undoes that, the other's Removal has nothing left to bring back, here or in the file it went to. */
function isSpent(store: NoteStore, r: Removal): boolean {
  const lost = r.coachings.flatMap((c) => c.notes);
  if (!lost.length) return false;
  const standing = new Map([...coachingsFor(store, r.path), ...elsewhereThan(store, r.path)].flatMap((c) => c.notes.map((n) => [n.id, placesIn(n)])));
  return lost.every((n) => (standing.get(n.id) ?? 0) >= placesIn(n));
}

function newest(store: NoteStore, path: string, isUndone: boolean): Removal | null {
  for (let i = store.removals.length - 1; i >= 0; i--) {
    const r = store.removals[i];
    if (r && r.path === path && (r.how === 'undone') === isUndone && !isSpent(store, r)) return r;
  }
  return null;
}

/** The acts that took only Asides out of this file, newest first, as Removals. What one act did has one stamp. */
function asideActs(store: NoteStore, path: string): Removal[] {
  const acts = new Map<string, Map<string, string>>();
  for (const c of coachingsFor(store, path)) for (const a of c.asides ?? []) for (const name of Object.values(namesOf(c, a))) {
    const v = awaySince(store, name);
    if (v !== null) acts.set(v, (acts.get(v) ?? new Map<string, string>()).set(name, a.quote));
  }
  if (!acts.size) return [];
  const listed = new Set(store.removals.filter((r) => r.asides && r.path === path && !isSpent(store, r)).flatMap((r) => r.asides?.map((a) => a.name) ?? []));
  return [...acts].sort(([a], [b]) => (a < b ? 1 : -1)).flatMap(([v, names]) => {
    const asides = [...names].filter(([name]) => !listed.has(name)).map(([name, quote]) => ({ name, quote }));
    return asides.length ? [{ id: v, v, path, at: timeOf(v), how: asides.every((a) => isHereName(a.name)) ? 'cleared' : 'dismissed', coachings: [], logged: [], asides }] : [];
  });
}

/** The newest removal in this file, which is what an undo would bring back. */
export function lastRemoval(store: NoteStore, path: string): Removal | null {
  const kept = newest(store, path, false);
  const [act] = asideActs(store, path);
  return act && (!kept || (act.v ?? '') > (kept.v ?? '')) ? act : kept;
}

/** How the note with this root went the last time; null if no removal has it. */
export function howItWent(store: NoteStore, root: string): Removal['how'] | null {
  const had = store.removals.filter((r) => r.coachings.some((c) => c.notes.some((n) => rootOf(n.id) === root)));
  return had.reduce<Removal | null>((last, r) => (last && last.at > r.at ? last : r), null)?.how ?? null;
}

/** The newer Coachings that the last undo of a replacement took out, which `redoReplacement` brings back. */
export const lastUndone = (store: NoteStore, path: string) => newest(store, path, true);

export function undoRemoval(was: NoteStore, path: string, doc: string, at = Date.now()): NoteStore {
  const last = lastRemoval(was, path);
  if (!last) return was;
  const { store, back: given } = giveBack(was, path, last.coachings, last.after);
  // A note can have lost its places one by one, and some of them can still stand. It comes back once, with all of them.
  const most = new Map<string, number>();
  for (const n of given.flatMap((c) => c.notes)) most.set(n.id, Math.max(most.get(n.id) ?? 0, placesIn(n)));
  const isShort = (n: StoredNote) => placesIn(n) < (most.get(n.id) ?? 0);
  const whole = (c: Coaching) => (c.notes.some(isShort) ? withNotes(c, c.notes.filter((n) => !isShort(n))) : c);
  const returning = given.map(whole).filter(isWorthKeeping);
  const back = new Set(last.logged.map((o) => o.note));
  const outcomes = store.outcomes.filter((o) => o.note === undefined || !back.has(o.note));
  for (const o of last.logged) {
    // 0.3.0 did not say which note an Outcome is about.
    if (o.note !== undefined) continue;
    const i = outcomes.map((x) => x.at === o.at && x.source === o.source && x.family === o.family && x.level === o.level && x.outcome === o.outcome && x.delta === o.delta).lastIndexOf(true);
    if (i >= 0) outcomes.splice(i, 1);
  }
  const isNewer = (c: Coaching) => last.made?.some((m) => m.paragraph === c.paragraph && m.at === c.at) ?? false;
  const now = coachingsFor(store, path).map(whole).filter(isWorthKeeping);
  const newer = now.filter(isNewer);
  const taken = new Set(last.asides?.map((a) => a.name));
  const together = returning.reduce((list, c) => putBack(was, list, c, doc, taken), now.filter((c) => !isNewer(c)));
  const gone = withAsides(store.gone, last.asides?.map((a) => a.name) ?? [], 'back');
  const undone = { ...withPath(store, path, together), gone, outcomes, removals: store.removals.filter((r) => r !== last) };
  return newer.length ? keepRemoval(undone, placed<Removal>({ path, at, how: 'undone', coachings: newer, logged: [] }, lastMove(store, path))) : undone;
}

/** Take the newer Coachings after all. This is a replacement again, so it can be undone again. */
export function redoReplacement(store: NoteStore, path: string, doc: string, at: number): NoteStore {
  const last = lastUndone(store, path);
  if (!last) return store;
  const { store: ready, back } = giveBack(store, path, last.coachings, last.after);
  const without = { ...ready, removals: ready.removals.filter((r) => r !== last) };
  return back.reduce((s, c) => (c.piece ? putReading : putCoaching)(s, path, doc, c, at), without);
}

/** Is this text the one that the Coaching is about? For a whole piece, some parts must still begin as they did. */
function isAbout(c: Coaching, doc: string): boolean {
  if (!c.piece) return currentParagraph(doc, c.paragraph) !== null;
  const { parts } = c.piece;
  return parts.filter((p) => doc.includes(p.opening)).length >= parts.length * 0.3;
}

const QUOTE_SHOWN = 40;

export function shorten(quote: string): string {
  const flat = quote.replace(/\s+/g, ' ').trim();
  if (flat.length <= QUOTE_SHOWN) return flat;
  const cut = flat.slice(0, QUOTE_SHOWN);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : QUOTE_SHOWN)}…`;
}

/** What a clearing takes, in words: "2 done notes", or the summaries when no note goes. */
export function describeDone(lost: Coaching[], asides = lost.reduce((n, c) => n + (c.asides?.length ?? 0), 0)): string {
  const notes = lost.reduce((n, c) => n + c.notes.length, asides);
  if (notes) return `${notes} done ${notes === 1 ? 'note' : 'notes'}`;
  return `${lost.length} old ${lost.length === 1 ? 'summary' : 'summaries'}`;
}

const counted = (n: number, kind: string) => `${n} ${kind} ${n === 1 ? 'note' : 'notes'}`;

const isReading = (r: Removal) => r.coachings.length > 0 && r.coachings.every((c) => c.piece);

/** What was removed, by the words the writer saw. */
export function describeRemoval(r: Removal): string {
  if (isReading(r)) return r.how === 'replaced' ? 'The new reading replaced the older one' : 'Removed the reading of the whole piece';
  const [first, ...rest] = [...r.coachings.flatMap((c) => c.notes), ...(r.asides ?? [])];
  if (r.how === 'replaced') return first ? `The new coaching replaced ${counted(rest.length + 1, 'older')}` : `The new coaching replaced ${describeDone(r.coachings, 0)}`;
  if (!first) return `Cleared ${describeDone(r.coachings, 0)}`;
  if (r.how === 'dismissed' && r.logged[0]?.outcome === 'withdrawn') return `Removed the withdrawn note “${shorten(first.quote)}”`;
  if (r.how === 'dismissed') return `Dismissed “${shorten(first.quote)}”`;
  return `Cleared ${describeDone(r.coachings, r.asides?.length ?? 0)}: “${shorten(first.quote)}”${rest.length ? ` and ${rest.length} more` : ''}`;
}

const RETURNING: Record<Removal['how'], string> = { dismissed: '', cleared: 'cleared', replaced: 'older', undone: 'newer' };

/** The same things, named for bringing them back. */
export function describeReturn(r: Removal): string {
  if (isReading(r)) return r.how === 'dismissed' ? 'the reading of the whole piece' : `the ${RETURNING[r.how]} reading`;
  const notes = [...r.coachings.flatMap((c) => c.notes), ...(r.asides ?? [])];
  const [first] = notes;
  if (!first) return r.how === 'undone' ? describeDone(r.coachings, 0).replace('old', 'newer') : describeDone(r.coachings, 0);
  return r.how === 'dismissed' ? `“${shorten(first.quote)}”` : counted(notes.length, RETURNING[r.how]);
}

/** The store with its Traces changed; one that becomes undefined goes. */
function withTraces(store: NoteStore, change: (t: Trace) => Trace | undefined): NoteStore {
  let isNew = false;
  const outcomes = store.outcomes.map((o) => {
    const next = o.trace && change(o.trace);
    if (next === o.trace) return o;
    isNew = true;
    const { trace: _was, ...rest } = o;
    return next ? { ...rest, trace: next } : rest;
  });
  return isNew ? { ...store, outcomes } : store;
}

/** Forget where the writer rewrote anything. Notes made until now do not count again, also those that still stand. */
export const forgetTraces = (store: NoteStore): NoteStore => ({ ...withTraces(store, () => undefined), gone: { ...store.gone, [FORGOTTEN]: NOW } });

/** Where the file of this Evidence can be now, the likeliest first. More places than a few are of other files. */
export const placesOf = (store: NoteStore, { path, after }: Pick<Evidence, 'path' | 'after'>): string[] => [...placesSince(store, { path, after }).map((p) => p.path).slice(0, 3), path];

/**
 * Files stand again that were deleted, or that another computer renamed: this
 * one saw only that the old name went. A Trace goes to the new name at once,
 * for a second file can take the old one, and be renamed too.
 */
export const tracesFound = (store: NoteStore, exists: (path: string) => boolean): NoteStore => withTraces(store, (t) => {
  const own = { path: t.path, after: t.after };
  const is = store.moved.length || t.lost !== undefined ? [...placesSince(store, own).slice(0, 3), own].find((p) => exists(p.path)) : own;
  if (!is || (is.path === t.path && t.lost === undefined)) return t;
  const { lost: _lost, ...rest } = t;
  return is.path === t.path ? rest : placed({ ...rest, path: is.path }, is.after);
});

const moveOf = (from: string, to: string, into: string | undefined, folder?: true): Move => ({ from, to, ...(folder ? { folder } : {}), ...(into === undefined ? {} : { into }) });

/** Also for a file that has no notes here: another computer can have some for its old name. */
export function renamePath(store: NoteStore, from: string, to: string): NoteStore {
  const coachings = store.byPath[from];
  const into = lastMove(store, to);
  const removals = store.removals.some((r) => r.path === from) ? store.removals.map((r) => (r.path === from ? placed({ ...r, path: to }, into) : r)) : store.removals;
  let { byPath } = store;
  if (coachings) {
    byPath = { ...byPath, [to]: [...(byPath[to] ?? []), ...coachings.map((c) => placed(c, into))] };
    delete byPath[from];
  }
  const { outcomes } = withTraces(store, (t) => (t.path === from ? placed({ ...t, path: to }, into) : t));
  return { ...store, byPath, removals, outcomes, moved: [...store.moved, moveOf(from, to, into)] };
}

/** One move, however many files are in the folder. Notes can be here before their file is: then the file did not move, and `went` says so. */
export function renameFolder(store: NoteStore, from: string, to: string, went: (was: string, is: string) => boolean): NoteStore {
  const isIn = (path: string, folder: string) => path.startsWith(`${folder}/`);
  const nowAt = (path: string) => to + path.slice(from.length);
  const goes = (path: string) => isIn(path, from) && went(path, nowAt(path));
  let into: string | undefined;
  for (const m of store.moved) if ((m.from === to || isIn(m.from, to) || (m.folder && isIn(to, m.from))) && (m.v ?? '') > (into ?? '')) into = m.v;
  const byPath = { ...store.byPath };
  for (const [path, list] of Object.entries(store.byPath)) {
    if (!goes(path)) continue;
    delete byPath[path];
    byPath[nowAt(path)] = [...(byPath[nowAt(path)] ?? []), ...list.map((c) => placed(c, into))];
  }
  const removals = store.removals.map((r) => (goes(r.path) ? placed({ ...r, path: nowAt(r.path) }, into) : r));
  const { outcomes } = withTraces(store, (t) => (goes(t.path) ? placed({ ...t, path: nowAt(t.path) }, into) : t));
  return { ...store, byPath, removals, outcomes, moved: [...store.moved, moveOf(from, to, into, true)] };
}

interface Place {
  path: string;
  after: string | undefined;
}

/**
 * Where a file can be now that had this path after that move, the likeliest
 * first: along the oldest move that followed, as far as it leads. The later
 * ones are of files that took the path since.
 */
function placesSince(store: NoteStore, { path, after }: Place, seen = new Set<string>()): Place[] {
  const places: Place[] = [];
  for (const { to, v, into } of stepsFrom(store, path)) {
    // A folder move is one move for many files, so what was seen is a move of this path.
    if (v <= (after ?? '') || seen.has(`${v} ${path}`)) continue;
    seen.add(`${v} ${path}`);
    const next = { path: to, after: into };
    places.push(...placesSince(store, next, seen), next);
  }
  return places;
}

/**
 * The last move away from a path that has happened in this vault. The news of
 * a move can come before the file does. Then the file that still has the old
 * name is the one that will go, and what is done there now is before that move.
 */
function lastMoveHere(store: NoteStore, path: string, exists: (path: string) => boolean): string | undefined {
  const steps = stepsFrom(store, path);
  while (steps.length && !placesSince(store, { path, after: steps.at(-2)?.v }).some((p) => exists(p.path))) steps.pop();
  return steps.at(-1)?.v;
}

/** What the writer just did, dated by the moves that have happened here. It has no stamp yet. */
export function beforeMoves(store: NoteStore, exists: (path: string) => boolean): NoteStore {
  if (!store.moved.length) return store;
  const place = <T extends Coaching | Removal>(x: T, path: string): T => {
    return x.v !== undefined || x.after === undefined ? x : placed(x, lastMoveHere(store, path, exists));
  };
  let { byPath } = store;
  for (const [path, all] of Object.entries(byPath)) {
    const next = all.map((c) => place(c, path));
    if (next.some((c, i) => c !== all[i])) byPath = { ...byPath, [path]: next };
  }
  const removals = store.removals.map((r) => place(r, r.path));
  return byPath !== store.byPath || removals.some((r, i) => r !== store.removals[i]) ? { ...store, byPath, removals } : store;
}

const isCopyName = (key: string) => key.includes('~');
const isCopy = (c: Coaching) => isCopyName(c.id ?? '');
/** Copies are only made by `adoptMoved`, which adds the last `~` part. */
const originalOf = (key: string) => key.slice(0, key.lastIndexOf('~'));
/** What a copy was made of, the nearest first: that can be a copy too. */
const originsOf = (key: string): string[] => (isCopyName(key) ? [originalOf(key), ...originsOf(originalOf(key))] : []);
/**
 * Was it removed before that time? All that it came from must be gone. A copy
 * also goes when it stands beside its original, and nobody removed that.
 */
const isOriginGone = (store: NoteStore, kind: 'c' | 'n', key: string, before = '~') => originsOf(key).every((k) => (store.gone[`${kind}:${k}`] ?? '~') < before);

/** The paths that hold something of a file that went elsewhere, each with where that can be. */
export function leftBehind(store: NoteStore): Map<string, string[]> {
  const left = new Map<string, string[]>();
  if (!store.moved.length) return left;
  for (const from of new Set([...Object.keys(store.byPath), ...Object.keys(store.deleted), ...store.removals.map((r) => r.path)])) {
    if (!stepsFrom(store, from).length) continue;
    const here = [...(store.byPath[from] ?? []), ...(store.deleted[from]?.coachings ?? [])].filter((c) => !isCopy(c));
    const afters = new Set([...here, ...store.removals.filter((r) => r.path === from)].map((x) => x.after));
    const paths = new Set([...afters].flatMap((after) => placesSince(store, { path: from, after })).map((p) => p.path));
    if ([...paths].some((p) => p !== from)) left.set(from, [...paths]);
  }
  return left;
}

/**
 * Another computer still had a file under its old name, and coached it there
 * or removed notes. All that goes where the file went, if it fits the text
 * there: `texts` has the files that exist, by path, also the one at `from`.
 */
export function followMoves(store: NoteStore, from: string, texts: ReadonlyMap<string, string>): NoteStore {
  const goalOf = (x: { after?: string }, coachings: Coaching[], isSure: boolean): Place | undefined => {
    const places = placesSince(store, { path: from, after: x.after });
    const fits = (path: string) => coachings.some((c) => isAbout(c, texts.get(path) ?? ''));
    const fitting = places.find((p) => fits(p.path));
    const goal = fitting ?? (isSure && !fits(from) && places[0] && texts.has(places[0].path) ? places[0] : undefined);
    // The file can have come back to its old name.
    return goal?.path === from ? undefined : goal;
  };
  const byPath = { ...store.byPath };
  const goes = (c: Coaching): boolean => {
    const goal = isCopy(c) ? undefined : goalOf(c, [c], false);
    if (goal) byPath[goal.path] = [...(byPath[goal.path] ?? []), placed(c, goal.after)];
    return goal !== undefined;
  };
  const standing = store.byPath[from] ?? [];
  const held = store.deleted[from]?.coachings ?? [];
  const stay = standing.filter((c) => !goes(c));
  const wait = held.filter((c) => !goes(c));
  const removals = store.removals.map((r) => {
    // What was cleared need not be in the text any more. Before 0.4.0 a Removal did not say which file it is of.
    const goal = r.path === from ? goalOf(r, r.coachings, r.id !== undefined) : undefined;
    return goal ? placed({ ...r, path: goal.path }, goal.after) : r;
  });
  const isSame = stay.length === standing.length && wait.length === held.length && removals.every((r, i) => r === store.removals[i]);
  if (isSame) return store;
  if (stay.length) byPath[from] = stay;
  else delete byPath[from];
  return { ...store, byPath, removals, deleted: held.length ? withHeld(store.deleted, from, wait) : store.deleted };
}

function withHeld(deleted: NoteStore['deleted'], path: string, coachings: Coaching[]): NoteStore['deleted'] {
  const next = { ...deleted };
  const was = next[path];
  if (was && coachings.length) next[path] = { ...was, coachings };
  else delete next[path];
  return next;
}

/** The file was deleted. Its Coachings wait under its path: a sync, a git checkout or the trash can bring it back. */
export function removePath(was: NoteStore, path: string, at: number): NoteStore {
  const store = withTraces(was, (t) => (t.lost === undefined && (t.path === path || (was.moved.length && placesOf(was, { path: t.path, after: t.after }).includes(path))) ? { ...t, lost: at } : t));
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
  const fits = held.coachings.filter((c) => isAbout(c, doc));
  if (!fits.length) return store;
  const deleted = withHeld(store.deleted, path, held.coachings.filter((c) => !fits.includes(c)));
  const here = coachingsFor(store, path);
  // The file can have gone and come back with its notes, and then the copies left here are of these.
  const isHere = (c: Coaching) => here.some((h) => originsOf(coachingKey(c)).includes(coachingKey(h)));
  const back = fits.filter((c) => !isHere(c)).map((c) => lessRemoved(store, c)).filter((c) => c !== null);
  return { ...withPath(store, path, back.reduce((list, c) => putBack(store, list, c, doc), here)), deleted };
}

/** A copy less the notes that were removed from its original: all, or those removed before it was made. Null if nothing is left. */
function lessRemoved(store: NoteStore, c: Coaching, isAll = true): Coaching | null {
  if (!isCopy(c)) return c;
  const notes = c.notes.filter((n) => !isCopyName(n.id) || !isOriginGone(store, 'n', n.id, isAll ? undefined : n.v));
  if (!isOriginGone(store, 'c', coachingKey(c), isAll ? undefined : c.v)) return notes.length === c.notes.length ? c : withNotes(c, notes);
  const { asides: _asides, unshown: _unshown, ...rest } = withNotes(c, notes);
  return notes.length ? { ...rest, sayback: '', job: '', carried: true } : null;
}

/**
 * Copies and originals can meet when a file moved and moved back, or when
 * two computers did not know the same. Where both stand, or the original
 * waits for a file while its copy stands, the original stands. It goes
 * without the notes that were removed from the copy. A copy never says what
 * was removed before it was made.
 */
export function joinCopies(store: NoteStore): NoteStore {
  let next = store;
  const waiting = new Map(Object.entries(store.deleted).flatMap(([path, d]) => d.coachings.filter((c) => !isCopy(c)).map((c) => [coachingKey(c), { path, c }] as const)));
  for (const [path, all] of Object.entries(store.byPath)) {
    if (!all.some((c) => isCopy(c) || c.notes.some((n) => isCopyName(n.id)))) continue;
    const less = (c: Coaching, copy: Coaching): Coaching => {
      const mark = coachingKey(copy).slice(coachingKey(c).length);
      const notes = c.notes.filter((n) => store.gone[`n:${n.id}${mark}`] === undefined);
      return notes.length === c.notes.length ? c : withNotes(c, notes);
    };
    const here = new Map(all.map((c) => [coachingKey(c), c]));
    const isBack = (c: Coaching) => placesSince(store, { path, after: c.after }).some((p) => p.path === path);
    const removed = store.removals.flatMap((r) => (r.path === path ? r.coachings : []));
    let joined = all.flatMap((c) => {
      if (!isCopy(c)) return all.filter((o) => originsOf(coachingKey(o)).includes(coachingKey(c))).reduce(less, c);
      const original = originalOf(coachingKey(c));
      if (originsOf(coachingKey(c)).some((k) => here.has(k))) return [];
      const wait = waiting.get(original);
      if (wait) {
        waiting.delete(original);
        // They change places, for the other file can still come back.
        const held = (next.deleted[wait.path]?.coachings ?? []).map((h) => (h === wait.c ? { ...c, ...(wait.c.held === undefined ? {} : { held: wait.c.held }) } : h));
        next = { ...next, deleted: withHeld(next.deleted, wait.path, held) };
        const { held: _held, ...back } = wait.c;
        return placed(less(back, c), c.after);
      }
      // The original stood here too, on another computer, if the file came back or if it was removed here.
      return lessRemoved(store, c, isBack(c) || removed.some((x) => coachingKey(x) === original)) ?? [];
    });
    // A note can also have come alone, into a Coaching of the same words.
    const ids = new Set(joined.flatMap((c) => c.notes.map((n) => n.id)));
    const isDouble = (c: Coaching, n: StoredNote): boolean => {
      if (!isCopyName(n.id)) return false;
      const original = originalOf(n.id);
      return originsOf(n.id).some((id) => ids.has(id)) || isOriginGone(store, 'n', n.id, n.v)
        || (isBack(c) && isOriginGone(store, 'n', n.id))
        || (store.gone[`n:${original}`] !== undefined && removed.some((x) => x.notes.some((m) => m.id === original)));
    };
    joined = joined.map((c) => (c.notes.some((n) => isDouble(c, n)) ? withNotes(c, c.notes.filter((n) => !isDouble(c, n))) : c)).filter(isWorthKeeping);
    if (joined.length !== all.length || joined.some((c, i) => c !== all[i])) next = withPath(next, path, joined);
  }
  return next;
}

/**
 * A file that has no Coachings appeared just as another was deleted: it was
 * moved outside Obsidian. If it holds most of the coached paragraphs as they
 * were, it gets them. The deleted file keeps a copy, in case it returns. The
 * copies have names of their own, the same on each computer that sees the
 * move, so that no note is in two places and none is copied twice.
 */
export function adoptMoved(store: NoteStore, from: string, to: string, doc: string, exists: (path: string) => boolean = () => true): NoteStore {
  const held = store.deleted[from]?.coachings ?? [];
  const fits = held.filter((c) => (c.piece ? isAbout(c, doc) : doc.includes(c.paragraph)));
  if (!fits.length || fits.length * 2 < held.length || coachingsFor(store, to).length) return store;
  const going = held.filter((c) => isAbout(c, doc));
  const mark = `~${hash(from)}`;
  const copy = (c: Coaching): Coaching => ({ ...c, id: coachingKey(c) + mark, notes: c.notes.map((n) => ({ ...n, id: n.id + mark })) });
  const into = lastMoveHere(store, to, exists);
  const removals = store.removals.map((r) => (r.path === from ? placed({ ...r, path: to }, into) : r));
  const { outcomes } = withTraces(store, (t) => {
    if (t.path !== from) return t;
    const { lost: _lost, ...rest } = t;
    return placed({ ...rest, path: to }, into);
  });
  return { ...withPath(store, to, going.map((c) => placed(c, into))), outcomes, removals, deleted: withHeld(store.deleted, from, held.map((c) => (going.includes(c) ? copy(c) : c))), moved: [...store.moved, moveOf(from, to, into)] };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `tidy` looks its note up, so another thing there would stop the load of all notes. */
const isOutcome = (v: unknown): v is Partial<Outcome> => isObject(v) && (v.note === undefined || typeof v.note === 'string');
const isNote = (v: unknown): v is StoredNote => isObject(v) && typeof v.id === 'string' && typeof v.quote === 'string' && typeof v.paragraph === 'string';

export interface Loaded {
  store: NoteStore;
  /** Something in it could not be read, and is not in the store. */
  damaged: boolean;
  /** A version that knows no other computers saved it: before 0.4.0. */
  unstamped: boolean;
}

/** The newest entries of `all`, by stamp. */
const newestOf = <T>(all: T[], limit: number, stampOf: (x: T) => string): T[] => [...all].sort((a, b) => (stampOf(a) < stampOf(b) ? 1 : -1)).slice(0, limit);

/** The Aside was taken away so long ago that nobody can undo it. Its name in `gone` is enough to keep it away. */
const isForgotten = (store: NoteStore, c: Coaching, a: Aside, now: number) =>
  Object.values(namesOf(c, a)).some((name) => now - timeOf(awaySince(store, name) ?? 'zzzzzzzzz') >= KEEP_MS);

const lessForgotten = (store: NoteStore, c: Coaching, now: number) => lessAsides(c, (a) => isForgotten(store, c, a, now));

/** The store without the words of those Asides. The record is stamped, so that a file that still has them does not bring them back. */
export function forgetAsides(store: NoteStore, now: number): NoteStore {
  const isOld = (key: string) => key.startsWith('a:') && now - timeOf(store.gone[key] ?? '') >= KEEP_MS;
  if (!Object.keys(store.gone).some(isOld)) return store;
  const less = (all: Coaching[]) => {
    const next = all.map((c) => {
      const l = lessForgotten(store, c, now);
      return l === c ? c : { ...l, w: nextStamp(c) };
    });
    return next.some((c, i) => c !== all[i]) ? next : all;
  };
  let next = store;
  for (const [path, all] of Object.entries(store.byPath)) {
    const kept = less(all);
    if (kept !== all) next = { ...next, byPath: { ...next.byPath, [path]: kept } };
  }
  for (const [path, d] of Object.entries(store.deleted)) {
    const kept = less(d.coachings);
    if (kept !== d.coachings) next = { ...next, deleted: { ...next.deleted, [path]: { ...d, coachings: kept } } };
  }
  const removals = store.removals.map((r) => {
    const kept = less(r.coachings);
    return kept === r.coachings ? r : { ...r, coachings: kept, w: nextStamp(r) };
  });
  return removals.some((r, i) => r !== store.removals[i]) ? { ...next, removals } : next;
}

/** The store less what is past its time. The same store if nothing is. Nobody removed it, so it leaves no trace. */
export function tidy(store: NoteStore, now = Date.now()): NoteStore {
  const isInTime = (at: number) => now - at < KEEP_MS;
  let next = forgetAsides(store, now);
  if (!store.removals.every((r) => isInTime(r.at))) next = { ...next, removals: next.removals.filter((r) => isInTime(r.at)) };
  for (const [path, { at, coachings }] of Object.entries(next.deleted)) {
    const kept = coachings.filter((c) => isInTime(c.held ?? at));
    if (kept.length < coachings.length) next = { ...next, deleted: withHeld(next.deleted, path, kept) };
  }
  const past = pastTraces(store, now, KEEP_MS);
  if (past.size) next = { ...next, outcomes: next.outcomes.map((o) => {
    if (!past.has(o)) return o;
    const { trace: _past, ...rest } = o;
    // As with an Aside: a file that still has it does not bring it back.
    return { ...rest, w: nextStamp(o) };
  }) };
  // The oldest make room, as in `keepRemoval`: two computers can have 50 each.
  if (next.removals.length > REMOVAL_LIMIT) next = { ...next, removals: next.removals.slice(-REMOVAL_LIMIT) };
  next = lessOrphans(next, now);
  const gone = Object.entries(store.gone);
  if (gone.length > GONE_LIMIT) {
    const kept = [gone.filter(([key]) => key === FORGOTTEN), gone.filter(([key]) => isMarked(key)), gone.filter(([key]) => !isMarked(key) && key !== FORGOTTEN)].flatMap((all) => (all.length > GONE_LIMIT ? newestOf(all, GONE_LIMIT, ([, v]) => v) : all));
    if (kept.length < gone.length) next = { ...next, gone: Object.fromEntries(kept) };
  }
  if (store.moved.length > MOVE_LIMIT) next = { ...next, moved: store.moved.slice(-MOVE_LIMIT) };
  return next;
}

/**
 * The store as saved. 0.1.0 kept a flat list of
 * notes per path; each list becomes one Coaching per paragraph, with no
 * Sayback because none was kept. One damaged entry must not take the panel
 * down with it, and must not go unsaid either.
 */
export function readStore(raw: unknown): Loaded {
  const store = emptyStore();
  const unstamped = !isObject(raw) || raw.gone === undefined;
  if (raw === undefined) return { store, damaged: false, unstamped };
  let damaged = false;
  const sound = <T>(value: T, ok: boolean): T | null => {
    if (!ok) damaged = true;
    return ok ? value : null;
  };
  const object = (v: unknown) => (v === undefined ? {} : sound(v, isObject(v)) as Record<string, unknown> | null) ?? {};
  const list = (v: unknown) => (v === undefined ? [] : sound(v, Array.isArray(v)) as unknown[] | null) ?? [];
  const notes = (v: unknown) => list(v).filter((n): n is StoredNote => sound(n, isNote(n)) !== null).map(({ also, ...n }) => {
    const kept = also === undefined ? [] : list(also).filter((p): p is CardPlace => sound(p, isObject(p) && typeof p.quote === 'string' && typeof p.why === 'string') !== null);
    // The panel makes a name of it.
    if (n.family !== undefined && sound(n.family, typeof n.family === 'string') === null) n.family = '';
    return kept.length ? { ...n, also: kept } : n;
  });
  /** One that is damaged is still one that the reader noticed, so it counts as one that cannot be shown. */
  const asidesIn = ({ asides, unshown }: { asides?: unknown; unshown?: unknown }): Pick<Coaching, 'asides' | 'unshown'> => {
    if (asides === undefined) return {};
    const all: unknown[] = Array.isArray(asides) ? asides : [asides];
    const kept = all.filter((a): a is Aside => sound(a, isAside(a)) !== null);
    const known = unshown === undefined ? 0 : sound(unshown, typeof unshown === 'number' && unshown > 0) === null ? 1 : unshown as number;
    const lost = known + all.length - kept.length;
    return { asides: kept, ...(lost ? { unshown: lost } : {}) };
  };
  const coachings = (v: unknown) => list(v).filter((c): c is Coaching => sound(c, isObject(c) && typeof c.paragraph === 'string' && Array.isArray(c.notes)) !== null).map((c) => ({ ...c, notes: notes(c.notes), ...(c.was === undefined ? {} : { was: list(c.was).filter((l): l is EarlierLine => sound(l, isObject(l) && typeof l.says === 'string' && typeof l.key === 'string' && typeof l.at === 'number') !== null) }), ...asidesIn(c) }));

  const from = object(raw);
  sound(raw, !isObject(raw) || raw.byPath !== undefined);
  for (const [path, saved] of Object.entries(object(from.byPath))) {
    const all = list(saved);
    if (!all.length) continue;
    if (all.some((c) => isObject(c) && Array.isArray(c.notes)) || !all.some(isNote)) {
      store.byPath[path] = coachings(all);
      continue;
    }
    const groups = new Map<string, StoredNote[]>();
    for (const n of notes(all)) groups.set(n.paragraph, [...(groups.get(n.paragraph) ?? []), n]);
    store.byPath[path] = [...groups].map(([paragraph, own]) => ({ paragraph, sayback: '', job: '', at: own[0]?.at ?? 0, notes: own }));
  }
  const isRemoval = (v: unknown): v is Removal => isObject(v) && typeof v.at === 'number' && Array.isArray(v.coachings) && typeof v.path === 'string' && Array.isArray(v.logged) && (v.made === undefined || Array.isArray(v.made)) && (v.asides === undefined || (Array.isArray(v.asides) && v.asides.every((a) => isObject(a) && typeof a.name === 'string' && typeof a.quote === 'string')));
  store.removals = list(from.removals).filter((r): r is Removal => sound(r, isRemoval(r)) !== null)
    .map((r) => ({ ...r, coachings: coachings(r.coachings), logged: r.logged.filter((o) => sound(o, isOutcome(o)) !== null) }));
  for (const [path, held] of Object.entries(object(from.deleted))) {
    if (!isObject(held) || typeof held.at !== 'number' || !Array.isArray(held.coachings)) {
      damaged = true;
      continue;
    }
    const kept = coachings(held.coachings);
    if (kept.length) store.deleted[path] = { at: held.at, coachings: kept };
  }
  store.outcomes = list(from.outcomes).filter((o): o is Outcome => sound(o, isOutcome(o) && typeof o.at === 'number') !== null)
    .map(({ trace, ...o }) => (isTrace(trace) ? { ...o, trace } : o));
  for (const [key, v] of Object.entries(object(from.gone))) if (sound(v, isStamp(v)) !== null) store.gone[key] = v as string;
  const objections = list(from.objections).filter((o): o is Objection => sound(o, isObjection(o)) !== null);
  if (objections.length) store.objections = objections;
  store.moved = list(from.moved).filter((m): m is Move => sound(m, isObject(m) && typeof m.from === 'string' && typeof m.to === 'string' && isStamp(m.v)) !== null);
  return { store, damaged, unstamped };
}

export const loadStore = (raw: unknown, now?: number): NoteStore => tidy(readStore(raw).store, now);
