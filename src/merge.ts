// Two computers, one set of writing notes. Each computer changes its own store
// and hands it over whenever a sync tool happens to run; `merge` joins any two
// stores into the one that holds what both did.
//
// A store is seen here as a map of records: a Coaching, a note, a Removal, an
// Outcome, an Objection, a move of a file. Each record carries stamps, and the later stamp
// wins. Thus the join is a maximum: the order of the files, and a file read
// twice, change nothing.
//
//   v  when the record came to be, or came back
//   w  when what it says last changed; the same as v if absent
//
// They are compared in that order. So a note dismissed on one computer stays
// dismissed when another renames its file in the same hour: the rename changes
// what the note says of its place, not whether it is there. To be removed
// leaves a stamp in `gone`, because absence proves nothing: the other file may
// only be older.
//
// A stamp is later than every stamp its computer had seen, whatever the clocks
// say. An undo is thus always later than what it undoes.
//
// No import from "obsidian"; every function returns a new store.

import { NOW } from './asides';
import type { Objection } from './objection';
import type { Coaching, Move, NoteStore, Outcome, Removal, StoredNote } from './store';

const STAMP = /^[0-9a-z]{9}-[0-9a-z]*$/;
const stampAt = (ms: unknown, computer = '') => `${(typeof ms === 'number' && ms > 0 ? Math.floor(ms) : 0).toString(36).padStart(9, '0')}-${computer}`;
export const timeOf = (stamp: string) => parseInt(stamp, 36);
/**
 * For what a version without stamps did. When it did that, nobody knows, but
 * it was after all that its file had seen. Any act that somebody dated since
 * then is later than this. No computer's name is in it, so it is the same
 * wherever that file is read.
 */
export const justAfter = (...seen: string[]) => stampAt(Math.max(...seen.map(timeOf)) + 1);
export const isGuessed = (stamp: string) => stamp.endsWith('-');
/** Guessed for a file that had seen `seen`, once or a few times. */
export const isGuessedFrom = (stamp: string, seen: string) => isGuessed(stamp) && stamp >= seen && timeOf(stamp) - timeOf(seen) < 1000;
/** Of something that nobody dated: every date is later. */
export const UNDATED = stampAt(0);
export const isStamp = (v: unknown): v is string => typeof v === 'string' && STAMP.test(v);

function newestIn(store: NoteStore): number {
  let newest = 0;
  for (const r of flatten(store).values()) newest = Math.max(newest, timeOf(r.v), timeOf(r.w));
  return newest;
}

/** The clock of one computer: never behind a stamp it has seen. */
export class Clock {
  private last = 0;
  constructor(readonly computer: string, private readonly now: () => number = Date.now) {}

  see(store: NoteStore): void {
    this.last = Math.max(this.last, newestIn(store));
  }

  seeStamp(stamp: string): void {
    this.last = Math.max(this.last, timeOf(stamp));
  }

  /** No stamp it has given or seen is later than this. */
  latest(): string {
    return stampAt(this.last, this.computer);
  }

  tick(): string {
    this.last = Math.max(this.now(), this.last + 1);
    return stampAt(this.last, this.computer);
  }
}

/** This many Removals are kept, so that they can be undone. */
export const REMOVAL_LIMIT = 50;

/** A short name for a text. Not for secrets: it only has to differ when the texts do. */
export function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The same on every computer, also for a Coaching that an earlier version saved. */
export const coachingKey = (c: Coaching) => c.id ?? `${hash(c.paragraph)}.${c.at}`;
export const removalKey = (r: Removal) => r.id ?? `old.${r.at}.${hash(JSON.stringify([r.how, r.coachings, r.made]))}`;

type Said =
  | { kind: 'coaching'; path: string; held: number | undefined; coaching: Omit<Coaching, 'notes'> }
  | { kind: 'note'; in: string; path: string; after: string | undefined; note: StoredNote }
  | { kind: 'removal'; removal: Removal }
  | { kind: 'outcome'; outcome: Outcome }
  | { kind: 'objection'; objection: Objection }
  | { kind: 'move'; move: Move };

interface Rec {
  v: string;
  w: string;
  /** Absent when the record is gone. */
  says?: Said;
  /** A Coaching that has had notes. It is true once any computer saw one. */
  had?: boolean;
}
type Recs = Map<string, Rec>;

function plain(said: Said): string {
  const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted)
    : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, y]) => [k, sorted(y)]))
      : x);
  return JSON.stringify(sorted(said));
}

const saysSame = (a: Said | undefined, b: Said | undefined) => a === b || (!!a && !!b && (JSON.stringify(a) === JSON.stringify(b) || plain(a) === plain(b)));

function later(a: Rec, b: Rec): Rec {
  const won = pick(a, b);
  const had = a.v === b.v && won.says ? a.had || b.had : won.had;
  return had === won.had ? won : { ...won, had };
}

function pick(a: Rec, b: Rec): Rec {
  if (a.v !== b.v) return a.v > b.v ? a : b;
  if (!a.says || !b.says) return a.says ? b : a;
  if (a.w !== b.w) return a.w > b.w ? a : b;
  // Only a version that knows no stamps makes two of one: then any fixed choice will do.
  return saysSame(a.says, b.says) || plain(a.says) > plain(b.says) ? a : b;
}

function add(recs: Recs, key: string, rec: Rec): void {
  const other = recs.get(key);
  recs.set(key, other ? later(other, rec) : rec);
}

function stamps(x: { v?: string; w?: string }, at: unknown): { v: string; w: string } {
  const v = isStamp(x.v) ? x.v : stampAt(at);
  return { v, w: isStamp(x.w) && x.w > v ? x.w : v };
}

/** The least that is later than what this record says now, and the same on every computer. For what time does to it, and no person. */
export const nextStamp = (x: { v?: string; w?: string; at: number }): string => justAfter(stamps(x, x.at).w);

const bare = <T extends { v?: string; w?: string }>(x: T): T => {
  const { v: _v, w: _w, ...rest } = x;
  return rest as T;
};

function flatten(store: Partial<NoteStore>): Recs {
  const recs: Recs = new Map();
  const coaching = (path: string, c: Coaching, held?: number) => {
    const key = coachingKey(c);
    const { notes, emptied, held: own, stray, ...rest } = c;
    if (!stray) add(recs, `c:${key}`, { ...stamps(c, c.at), had: notes.length > 0 || !!emptied, says: { kind: 'coaching', path, held: held === undefined ? undefined : own ?? held, coaching: bare(rest) } });
    for (const n of notes) {
      const { home, ...note } = n;
      add(recs, `n:${n.id}`, { ...stamps(n, n.at), says: { kind: 'note', in: (stray && home?.in) || key, path: home?.path ?? path, after: home?.path === undefined ? c.after : home.after, note: bare(note) } });
    }
  };
  for (const [path, list] of Object.entries(store.byPath ?? {})) for (const c of list) coaching(path, c);
  for (const [path, d] of Object.entries(store.deleted ?? {})) for (const c of d.coachings) coaching(path, c, d.at);
  for (const r of store.removals ?? []) add(recs, `r:${removalKey(r)}`, { ...stamps(r, r.at), says: { kind: 'removal', removal: bare(r) } });
  const seen = new Map<string, number>();
  for (const o of store.outcomes ?? []) {
    let key = o.note;
    if (key === undefined) {
      const same = hash(JSON.stringify([o.at, o.source, o.family, o.level, o.outcome, o.delta]));
      const nth = seen.get(same) ?? 0;
      seen.set(same, nth + 1);
      key = `~${same}.${nth}`;
    }
    add(recs, `o:${key}`, { ...stamps(o, o.at), says: { kind: 'outcome', outcome: { ...bare(o), note: key } } });
  }
  for (const o of store.objections ?? []) add(recs, `j:${o.note}`, { ...stamps(o, o.at), says: { kind: 'objection', objection: bare(o) } });
  // A name can be used again and go elsewhere again, so each move is a record of its own. It never changes.
  for (const m of store.moved ?? []) add(recs, `m:${m.v}`, { ...stamps(m, 0), says: { kind: 'move', move: bare(m) } });
  // 0.3.0 left no stamp for what it removed, but its Removals tell.
  for (const r of store.removals ?? []) {
    if (r.v) continue;
    const at = { v: stampAt(r.at), w: stampAt(r.at) };
    for (const c of r.coachings) for (const key of [`c:${coachingKey(c)}`, ...c.notes.map((n) => `n:${n.id}`)]) if (!recs.has(key)) recs.set(key, at);
  }
  for (const [key, v] of Object.entries(store.gone ?? {})) if (isStamp(v)) add(recs, key, { v, w: v });
  return recs;
}

const byStamp = (a: { v?: string }, b: { v?: string }) => ((a.v ?? '') < (b.v ?? '') ? -1 : (a.v ?? '') > (b.v ?? '') ? 1 : 0);
const byText = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

function unflatten(recs: Recs): NoteStore {
  const groups = new Map<string, { path: string; held: number | undefined; c: Coaching }>();
  const strays = new Map<string, { path: string; held: undefined; c: Coaching }>();
  const store: NoteStore = { byPath: {}, outcomes: [], removals: [], deleted: {}, gone: {}, moved: [] };
  const notes: { rec: Rec; says: Extract<Said, { kind: 'note' }> }[] = [];
  for (const [key, rec] of recs) {
    const { says, v, w } = rec;
    const stamped = w === v ? { v } : { v, w };
    if (!says) store.gone[key] = v;
    else if (says.kind === 'coaching') groups.set(key.slice(2), { path: says.path, held: says.held, c: { ...says.coaching, notes: [], ...(rec.had ? { emptied: true } : {}), ...stamped } });
    else if (says.kind === 'note') notes.push({ rec, says });
    else if (says.kind === 'removal') store.removals.push({ ...says.removal, ...stamped });
    else if (says.kind === 'outcome') store.outcomes.push({ ...says.outcome, ...stamped });
    else if (says.kind === 'objection') (store.objections ??= []).push({ ...says.objection, ...stamped });
    else store.moved.push({ ...says.move, v });
  }
  notes.sort((a, b) => a.says.note.at - b.says.note.at || byText(a.says.note.id, b.says.note.id));
  for (const { rec: { v, w }, says } of notes) {
    let group = groups.get(says.in);
    if (!group) {
      // Its Coaching is gone, but someone wanted this note after that. It stands alone, with the words it is about.
      const at = JSON.stringify([says.path, says.after, says.note.paragraph]);
      group = strays.get(at) ?? { path: says.path, held: undefined, c: { paragraph: says.note.paragraph, sayback: '', job: '', at: says.note.at, notes: [], carried: true, stray: true, ...(says.after === undefined ? {} : { after: says.after }) } };
      strays.set(at, group as { path: string; held: undefined; c: Coaching });
    }
    // What its record says of its place, where that is not where it stands.
    const home = { ...(coachingKey(group.c) === says.in ? {} : { in: says.in }), ...(group.path === says.path && group.c.after === says.after ? {} : { path: says.path, ...(says.after === undefined ? {} : { after: says.after }) }) };
    delete group.c.emptied;
    group.c.notes.push({ ...says.note, v, ...(w === v ? {} : { w }), ...(Object.keys(home).length ? { home } : {}) });
  }
  const all = [...groups.values(), ...strays.values()].sort((a, b) => a.c.at - b.c.at || byText(coachingKey(a.c), coachingKey(b.c)));
  for (const { path, held, c } of all) {
    if (held === undefined) (store.byPath[path] ??= []).push(c);
    else {
      const d = (store.deleted[path] ??= { at: held, coachings: [] });
      d.at = Math.max(d.at, held);
      d.coachings.push({ ...c, held });
    }
  }
  store.removals.sort((a, b) => byStamp(a, b) || byText(removalKey(a), removalKey(b)));
  store.moved.sort(byStamp);
  store.objections?.sort((a, b) => byStamp(a, b) || byText(a.note, b.note));
  store.outcomes.sort((a, b) => a.at - b.at || byStamp(a, b) || byText(a.note ?? '', b.note ?? ''));
  return store;
}

/** All that the stores hold together. */
export function merge(...stores: NoteStore[]): NoteStore {
  const all: Recs = new Map();
  for (const s of stores) for (const [key, rec] of flatten(s)) add(all, key, rec);
  return unflatten(all);
}

const isKnown = (old: Rec | undefined, now: Rec) => !!old && old.v === now.v && old.w === now.w && !!old.had === !!now.had && saysSame(old.says, now.says);

/** The part of `store` that `other` does not have, as a store to be merged; null when there is none. */
export function missingFrom(other: NoteStore, store: NoteStore): NoteStore | null {
  const has = flatten(other);
  const part: Recs = new Map([...flatten(store)].filter(([key, rec]) => !isKnown(has.get(key), rec)));
  return part.size ? unflatten(part) : null;
}

/** Names one record as it came to be. Short, for a file has one for each of its notes. */
const markOf = (key: string, v: string) => hash(`${key}@${v}`).slice(-MARK).padStart(MARK, '0');
/**
 * Two marks that are the same by accident would remove a note that nobody
 * removed. With 5,000 notes here and 5,000 others in the file, ten letters
 * make that 1 in 80 million.
 */
const MARK = 10;
export const isMarked = (key: string) => key.startsWith('n:') || key.startsWith('c:');

/**
 * What a file holds, said beside it. A version without stamps hands this on
 * as it got it, while it changes the notes. Then the two together tell what
 * that version removed and what it brought back.
 */
export interface Held {
  /** Nothing in the file is later. */
  at: string;
  /** A mark for each note and Coaching in it. */
  has: string;
}

export function heldIn(store: NoteStore, clock: Clock): Held {
  let has = '';
  for (const [key, rec] of flatten({ byPath: store.byPath, deleted: store.deleted })) if (rec.says && isMarked(key)) has += markOf(key, rec.v);
  return { at: clock.latest(), has };
}

/**
 * Take in a store that a version without stamps saved. Under a stamp we know,
 * it can say something else than we do: that version changed it and could not
 * say when. It read the stamp, so it was later. The same goes for what it was
 * given and does not have any more, and for what it was not given and has.
 *
 * Its undo leaves nothing. So a note that is there again, and that only such a
 * version removed, is there: this can also be an older file, but a note too
 * many costs a click, and a lost one costs the work.
 */
export function mergeUnstamped(ours: NoteStore, theirs: NoteStore, held?: Held): NoteStore {
  const mine = flatten(ours);
  const all = new Map(mine);
  const found = flatten(theirs);
  const given = new Set<string>();
  for (let i = 0; held && i < held.has.length; i += MARK) given.add(held.has.slice(i, i + MARK));
  for (const [key, rec] of found) {
    const old = mine.get(key);
    const isChanged = old?.says && rec.says && old.v === rec.v && old.w === rec.w && !saysSame(old.says, rec.says);
    const wasRemoved = isMarked(key) && old && !old.says && rec.says;
    // Removed here before that file was written, so it was not in there: someone brought it back.
    const isBack = wasRemoved && (held && old.v <= held.at ? !given.has(markOf(key, rec.v)) : isGuessed(old.v));
    const v = old && justAfter(old.v, old.w, held?.at ?? UNDATED);
    add(all, key, v && isChanged ? { ...rec, w: v } : v && isBack ? { ...rec, v, w: v } : rec);
  }
  if (held) {
    for (const [key, old] of mine) {
      if (!old.says || !isMarked(key) || found.get(key)?.says || !given.has(markOf(key, old.v))) continue;
      const v = justAfter(old.v, held.at);
      add(all, key, { v, w: v });
    }
  }
  return unflatten(all);
}

/**
 * The writer changed `prev` into `next`: stamp what differs. One act has one
 * stamp. Only what was touched is looked at, so an act in a large store costs
 * no more than its own file.
 */
export function stamp(prev: NoteStore, next: NoteStore, clock: Clock, outcomeLimit: number): { store: NoteStore; change: NoteStore | null } {
  if (prev === next) return { store: next, change: null };
  const changedOf = <T>(a: Record<string, T>, b: Record<string, T>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  const paths = changedOf(prev.byPath, next.byPath);
  const held = changedOf(prev.deleted, next.deleted);
  const only = <T>(from: Record<string, T>, keys: string[]) => Object.fromEntries(keys.flatMap((k) => (from[k] === undefined ? [] : [[k, from[k]]])));
  const without = <T>(list: T[], other: T[]) => {
    const known = new Set(other);
    return list.filter((x) => !known.has(x));
  };
  // The oldest Outcomes and Removals make room for new ones. Nobody took them away, so they leave no trace.
  const outgoing = without(prev.outcomes, next.outcomes);
  const removed = next.outcomes.length >= outcomeLimit ? outgoing.filter((o) => o.at > (next.outcomes[0]?.at ?? 0)) : outgoing;
  const oldest = next.removals.length >= REMOVAL_LIMIT && next.removals[0] ? prev.removals.indexOf(next.removals[0]) : 0;
  const undone = without(prev.removals, next.removals).filter((r) => prev.removals.indexOf(r) >= oldest);
  const was = flatten({ byPath: only(prev.byPath, paths), deleted: only(prev.deleted, held), removals: undone, outcomes: removed, objections: without(prev.objections ?? [], next.objections ?? []) });

  const now = clock.tick();
  const removals = next.removals.map((r) => (r.id || prev.removals.includes(r) ? r : { ...r, id: now }));
  // One act moves one file at most.
  const moved = next.moved.map((m) => (m.v ? m : { ...m, v: now }));
  const after = flatten({ byPath: only(next.byPath, paths), deleted: only(next.deleted, held), moved: without(moved, prev.moved), removals: without(removals, prev.removals), outcomes: without(next.outcomes, prev.outcomes), objections: without(next.objections ?? [], prev.objections ?? []) });
  const part: Recs = new Map();
  for (const [key, found] of after) {
    const old = was.get(key);
    if (!found.says) continue;
    const rec = old?.says && old.had ? { ...found, had: true } : found;
    if (!old?.says) part.set(key, { ...rec, v: now, w: now });
    // An answer to a new Objection is a new record, not a change of the last one: a removal that did not know of it must not win.
    else if (!saysSame(old.says, rec.says)) part.set(key, { ...rec, v: rec.says?.kind === 'objection' ? now : old.v, w: now });
    else if (rec.had && !old.had) part.set(key, { ...old, had: true });
  }
  for (const [key, old] of was) if (old.says && !after.get(key)?.says) part.set(key, { v: now, w: now });
  if (next.gone !== prev.gone) for (const key in next.gone) if (next.gone[key] === NOW) part.set(key, { v: now, w: now });
  if (!part.size) return { store: next, change: null };

  const mark = <T extends { v?: string; w?: string }>(key: string, x: T): T => {
    const rec = part.get(key);
    if (rec) return { ...bare(x), v: rec.v, ...(rec.w === rec.v ? {} : { w: rec.w }) };
    // Unchanged, but it can be an older copy of itself, out of a Removal.
    const old = was.get(key);
    return old && stamps(x, 0).v !== old.v ? { ...bare(x), v: old.v, ...(old.w === old.v ? {} : { w: old.w }) } : x;
  };
  const marked = (list: Coaching[]) => list.map((c): Coaching => {
    const notes = c.notes.map((n) => mark(`n:${n.id}`, n));
    if (c.stray) return { ...c, notes };
    const key = `c:${coachingKey(c)}`;
    const emptied = !notes.length && !c.emptied && was.get(key)?.says && was.get(key)?.had;
    return { ...mark(key, c), notes, ...(emptied ? { emptied } : {}) };
  });
  const standing = (list: Coaching[]) => marked(list).map(({ held: _held, ...c }) => c);
  const byPath = { ...next.byPath };
  for (const p of paths) if (byPath[p]) byPath[p] = standing(byPath[p]);
  const deleted = { ...next.deleted };
  for (const p of held) if (deleted[p]) deleted[p] = { ...deleted[p], coachings: marked(deleted[p].coachings) };
  let { gone } = next;
  // Copied only when it changes: it can be long, and a rename comes for each file.
  if ([...part].some(([key, rec]) => !rec.says || key in gone)) {
    gone = { ...gone };
    for (const [key, rec] of part) if (rec.says) delete gone[key];
      else gone[key] = rec.v;
  }
  const store: NoteStore = {
    byPath,
    deleted,
    gone,
    removals: removals.map((r) => mark(`r:${removalKey(r)}`, r)),
    outcomes: next.outcomes.map((o) => (o.note === undefined ? o : mark(`o:${o.note}`, o))),
    moved,
    ...(next.objections ? { objections: next.objections.map((o) => mark(`j:${o.note}`, o)) } : {}),
  };
  return { store, change: unflatten(part) };
}
