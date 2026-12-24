// Where the writer rewrote words that a note was about, so that a later note
// of the same Family can lead back there.
//
// An Outcome never said which file and paragraph it was about. Since 0.9.0 one
// that is `rewritten` has a Trace: the path, and codes made from the paragraph
// and the Quote. The writer's words are not in it. They are read from their
// own note each time, so what was deleted or put in a comment is not shown.
//
// A Trace claims more than a mark in the editor does, and that two texts share
// a third of their words does not carry it (ledger of 0.7.0). So the paragraph
// must be sure to be the same: same-text.ts has the rule. And its words must be
// others, not only written in another way: see reworded.ts. In doubt there is none.
//
// Nothing here says that a kind comes back more for this writer than for
// another one: that is not known (ledger of 0.9.0).
//
// No import from "obsidian".

import { wordsOf } from './locate';
import { hash, timeOf } from './merge';
import { paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { AsRead, codeOfWords } from './reworded';
import { FORMULA, isEditOf, rowsOf, shareAny } from './same-text';
import { isWithdrawn } from './store';
import type { Coaching, NoteStore, Outcome, StoredNote } from './store';
import { sentIn } from './without-comments';

export interface Trace {
  path: string;
  /** As in a Coaching. */
  after?: string;
  /** When the note was made. */
  made: number;
  /** Codes of some rows of words of the paragraph, as it read when the note went. */
  rows: string;
  /** How many words the Quote had, and their code. */
  quote: string;
  /** When its file was deleted. */
  lost?: number;
}

/** So many are kept, the newest, and none longer than this. */
export const TRACE_LIMIT = 500;
export const TRACE_MS = 365 * 86_400_000;
/** In `gone`: the writer had all of them forgotten. */
export const FORGOTTEN = 'k:';

const CODE = 6;
const CODES = 8;
/** Of the shorter of two texts. A template or a motto that all notes begin with is less. */
const COPIED = 0.2;
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const codeOf = (text: string) => hash(text).slice(-CODE).padStart(CODE, '0');

/** One text, split once however many places are looked for in it. */
export class Looked {
  private split: { p: Paragraph; words: string[]; rows: Set<string> }[] | null = null;
  private sent: ReturnType<typeof sentIn> | null = null;
  private asRead: AsRead | null = null;
  private allRows: Set<string> | null = null;
  constructor(readonly text: string) {}

  /** The paragraph in which the words of this Quote were changed; null if they were not, or if it is not sure. */
  reworded(quote: string, paragraph: string): Paragraph | null {
    if (this.text.includes(quote)) return null;
    const p = this.editOf(paragraph);
    return p && (this.asRead ??= new AsRead(this.text)).reworded(quote, paragraph, p.text) ? p : null;
  }

  private all() {
    return this.split ??= paragraphs(this.text).map((p) => {
      const words = wordsOf(p.text);
      return { p, words, rows: rowsOf(words, FORMULA) };
    });
  }

  /** The paragraph that this older text became, if that is sure. */
  private editOf(older: string): Paragraph | null {
    const rows = rowsOf(wordsOf(older), FORMULA);
    const [found, other] = this.all().filter((q) => shareAny(q.rows, rows));
    return found && !other && isEditOf(older, found.p.text) ? found.p : null;
  }

  /** The codes of a paragraph: the same few rows wherever it is read. */
  codesOf(p: Paragraph): string {
    const rows = this.all().find((q) => q.p === p)?.rows ?? [];
    return [...rows].map(codeOf).sort().slice(0, CODES).join('');
  }

  /** The paragraph with these codes. After an edit some are gone; two that are left are no chance. */
  withCodes(codes: string): Paragraph | null {
    const wanted = new Set(codes.match(new RegExp(`.{${CODE}}`, 'g')) ?? []);
    if (!wanted.size) return null;
    const [found, other] = this.all().map((q) => ({ p: q.p, n: new Set([...q.rows].map(codeOf).filter((c) => wanted.has(c))).size })).filter((q) => q.n);
    return found && !other && found.n >= Math.min(2, wanted.size) ? found.p : null;
  }

  /** What a reader can see of a paragraph; empty when it is in a comment. */
  shown(p: Paragraph): string {
    this.sent ??= sentIn(this.text);
    const { paragraph, unclear } = this.sent(p);
    return unclear ? '' : flat(paragraph);
  }

  /** Is the text that has this paragraph a copy of this one? A long row of its words stands here too, or a good part of the shorter text stands in both. */
  isCopyOf(other: Looked, p: Paragraph): boolean {
    const rows = rowsOf(wordsOf(p.text));
    if (this.all().some((q) => shareAny(rowsOf(q.words), rows))) return true;
    const [a, b] = [this.rowsOfAll(), other.rowsOfAll()];
    const [less, more] = a.size < b.size ? [a, b] : [b, a];
    let both = 0;
    for (const r of less) if (more.has(r)) both++;
    return both > less.size * COPIED;
  }

  private rowsOfAll(): Set<string> {
    return this.allRows ??= new Set(this.all().flatMap((q) => [...q.rows]));
  }
}

/** The paragraph in which the writer rewrote what this note is about; null if they did not, or if it is not sure. */
function rewrittenIn(look: Looked, c: Coaching, n: StoredNote): { p: Paragraph; quote: string } | null {
  if (!c.isAlone || n.paragraph !== c.paragraph) return null;
  for (const { quote } of [n, ...(n.also ?? [])]) {
    const p = look.reworded(quote, c.paragraph);
    if (p) return { p, quote };
  }
  return null;
}

/** For the Outcome of a note that goes now. */
export function traceOf(path: string, after: string | undefined, look: Looked, c: Coaching, n: StoredNote): Trace | null {
  const found = rewrittenIn(look, c, n);
  const rows = found && look.codesOf(found.p);
  return rows ? { path, ...(after === undefined ? {} : { after }), made: n.at, rows, quote: codeOfWords(found.quote, codeOf) } : null;
}

export const isTrace = (v: unknown): v is Trace => {
  const t = v as Partial<Trace> | null;
  return typeof t === 'object' && t !== null && typeof t.path === 'string' && typeof t.made === 'number' && typeof t.rows === 'string' && typeof t.quote === 'string';
};

const forgottenAt = ({ gone }: Pick<NoteStore, 'gone'>) => timeOf(gone[FORGOTTEN] ?? '0');

/** Is what was made then still to be shown? */
export const isKept = (store: Pick<NoteStore, 'gone'>, made: number, now: number) => now - made < TRACE_MS && made > forgottenAt(store);

/** The note was about something that is not there, so its kind says nothing about these words. Another computer can have logged it before it knew. */
const isOfWithdrawn = (store: NoteStore, o: Outcome) => o.note !== undefined && isWithdrawn(store, o.note);

/** The Outcomes whose Trace is past its time, or of a note that was withdrawn. */
export function pastTraces(store: NoteStore, now: number, lostFor: number): Set<Outcome> {
  const all = store.outcomes.filter((o) => o.trace);
  const made = (o: Outcome) => o.trace?.made ?? 0;
  const newest = all.length > TRACE_LIMIT ? new Set([...all].sort((a, b) => made(b) - made(a) || ((a.note ?? '') < (b.note ?? '') ? -1 : 1)).slice(0, TRACE_LIMIT)) : null;
  return new Set(all.filter((o) => isOfWithdrawn(store, o) || !isKept(store, made(o), now) || now - (o.trace?.lost ?? now) >= lostFor || (newest && !newest.has(o))));
}

/** Something that says where words of one Family were rewritten: a note that still stands, or the Trace of one that went. */
export interface Evidence {
  path: string;
  after: string | undefined;
  made: number;
  find(look: Looked): Paragraph | null;
}

const known = new WeakMap<NoteStore['outcomes'], { byPath: NoteStore['byPath']; gone: NoteStore['gone']; objections: NoteStore['objections']; families: Map<string, Evidence[]> }>();

/** What the store has on each Family, the newest first. Made once for a store: the panel asks at each key. */
export function evidenceIn(store: NoteStore): Map<string, Evidence[]> {
  const was = known.get(store.outcomes);
  if (was?.byPath === store.byPath && was.gone === store.gone && was.objections === store.objections) return was.families;
  const families = new Map<string, Evidence[]>();
  const add = (family: string, e: Evidence) => {
    const list = families.get(family);
    if (list) list.push(e);
    else families.set(family, [e]);
  };
  for (const o of store.outcomes) {
    const { trace: t, family } = o;
    if (t && !isOfWithdrawn(store, o)) add(family, { path: t.path, after: t.after, made: t.made, find: (look) => {
      const p = look.withCodes(t.rows);
      return p && !new AsRead(p.text).hasCode(t.quote, codeOf) ? p : null;
    } });
  }
  for (const [path, all] of Object.entries(store.byPath)) {
    for (const c of all) if (c.isAlone) for (const n of c.notes) if (!isWithdrawn(store, n.id)) add(n.family, { path, after: c.after, made: n.at, find: (look) => rewrittenIn(look, c, n)?.p ?? null });
  }
  for (const list of families.values()) list.sort((a, b) => b.made - a.made);
  known.set(store.outcomes, { byPath: store.byPath, gone: store.gone, objections: store.objections, families });
  return families;
}

export interface Rewritten {
  path: string;
  /** How its paragraph begins now, without comments. */
  opening: string;
  evidence: Evidence;
}

/** So many other notes at least. With the note that asks, that is three (ledger of 0.9.0: two of five notes by five writers had one kind in common in 36 of 100 draws, three in 3). */
export const LEAST = 2;
/** So many are shown, the newest. */
export const SHOWN = 5;
/** So many files are read for one Family. */
const READ_MOST = 40;
const OPENING = 90;

export function openingOf(text: string): string {
  if (text.length <= OPENING) return text;
  const cut = Array.from(text.slice(0, OPENING + 1)).slice(0, -1).join('');
  const space = cut.lastIndexOf(' ');
  return `${space > OPENING / 2 ? cut.slice(0, space) : cut}…`;
}

/**
 * The other notes in which the writer rewrote words for a note of this Family:
 * one place for each note, only what is there now, and none when they are too
 * few. `current` is the note that asks. A copy of a note is not another note.
 */
export async function rewrittenElsewhere(
  store: NoteStore,
  family: string,
  current: { path: string; look: Looked },
  /** Where that file can be now, the likeliest first. */
  whereIs: (e: Evidence) => string[],
  read: (path: string) => Promise<Looked | null>,
  now: number,
): Promise<Rewritten[]> {
  const found: Rewritten[] = [];
  const looks = [current.look];
  const seen = new Set([current.path]);
  const files = new Set<string>();
  for (const e of evidenceIn(store).get(family) ?? []) {
    if (found.length >= SHOWN) break;
    if (!isKept(store, e.made, now)) continue;
    for (const path of whereIs(e)) {
      if (seen.has(path) || (!files.has(path) && files.size >= READ_MOST)) continue;
      files.add(path);
      const look = await read(path);
      const p = look && e.find(look);
      const text = p ? look.shown(p) : '';
      if (!look || !p || !text) continue;
      seen.add(path);
      if (!looks.some((l) => l.isCopyOf(look, p))) {
        looks.push(look);
        found.push({ path, opening: openingOf(text), evidence: e });
      }
      break;
    }
  }
  return found.length >= LEAST ? found : [];
}
