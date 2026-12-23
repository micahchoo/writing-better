import { describe, expect, test } from 'bun:test';
import { Clock, coachingKey, heldIn, merge, mergeUnstamped, missingFrom, stamp } from '../src/merge';
import { OUTCOME_LIMIT, adoptMoved, clearDone, coachingsFor, countNotes, dismiss, emptyStore, followMoves, joinCopies, lastRemoval, lastUndone, leftBehind, loadStore, notesFor, putCoaching, redoReplacement, removePath, renamePath, restorePath, tidy, undoRemoval } from '../src/store';
import type { NoteStore, StoredNote } from '../src/store';

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1);
const PARAGRAPHS = [
  'I walked to the harbour before dawn. It was a very important moment for me, and the cold came up through the planks.',
  'The gulls followed the boats out. Somebody on the far wall was singing in a language that I could not place.',
  'My uncle spoke about nets and the price of diesel. He was very sure of himself and of the weather that day.',
];
const QUOTES = [['before dawn', 'a very important moment', 'through the planks'], ['The gulls', 'on the far wall', 'could not place'], ['about nets', 'the price of diesel', 'very sure of himself']];

/** One computer: its own clock, store, and the changes it wrote down. */
class Computer {
  store: NoteStore = emptyStore();
  changes: NoteStore[] = [];
  readonly clock: Clock;
  constructor(readonly name: string, readonly time: () => number) {
    this.clock = new Clock(name, time);
  }
  act(f: (s: NoteStore, now: number) => NoteStore): void {
    const { store, change } = stamp(this.store, f(this.store, this.time()), this.clock, OUTCOME_LIMIT);
    this.store = store;
    if (change) this.changes.push(change);
  }
  receive(other: NoteStore): void {
    const got = loadStore(JSON.parse(JSON.stringify(other)), this.time());
    const next = merge(this.store, got);
    const change = missingFrom(this.store, next);
    if (change) this.changes.push(change);
    this.store = next;
    this.clock.see(next);
  }
  /** Bring what was left under old names to the files that exist. */
  settle(files: Record<string, string>): void {
    for (const from of leftBehind(this.store).keys()) this.act((s) => followMoves(s, from, new Map(Object.entries(files))));
  }
  ids(path = 'a.md') {
    return notesFor(this.store, path).map((n) => n.id).sort();
  }
  private made = 0;
  private runs = 0;
  coach(i: number, quotes: number[], path = 'a.md', doc = PARAGRAPHS.join('\n\n')): void {
    const paragraph = PARAGRAPHS[i] as string;
    this.act((s, at) => {
      const notes = quotes.map((q): StoredNote => ({ id: `${this.name}${++this.made}`, paragraph, quote: QUOTES[i]?.[q] as string, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level: 'idea', offered: [], at }));
      return putCoaching(s, path, doc, { id: `${this.name}.${++this.runs}.${i}.${at}`, paragraph, sayback: `${this.name} reads ${this.made}`, job: '', at, notes }, at);
    });
  }
}
const DOC = PARAGRAPHS.join('\n\n');
let hour = 0;
const computers = (...skews: number[]) => {
  hour = 0;
  return skews.map((skew, i) => new Computer('abc'[i] as string, () => START + hour * 3_600_000 + skew));
};
const pair = (skewB = 0) => computers(0, skewB) as [Computer, Computer];
const exchange = (...all: Computer[]) => {
  for (let i = 0; i < 2; i++) for (const x of all) for (const y of all) if (x !== y) y.receive(x.store);
};

describe('two computers', () => {
  for (const skew of [0, -3 * DAY, 3 * DAY]) {
    const clocks = skew === 0 ? 'clocks agree' : `the other clock is 3 days ${skew < 0 ? 'slow' : 'fast'}`;
    test(`${clocks}: notes made on both stand together`, () => {
      const [a, b] = pair(skew);
      a.coach(0, [0, 1]);
      b.coach(1, [0]);
      exchange(a, b);
      expect(a.ids()).toEqual(['a1', 'a2', 'b1']);
      expect(b.store).toEqual(a.store);
    });
    test(`${clocks}: dismissed, cleared or replaced on one, it does not return from the other`, () => {
      const [a, b] = pair(skew);
      a.coach(0, [0, 1, 2]);
      b.coach(1, [0]);
      exchange(a, b);
      const old = b.store;
      hour = 1;
      b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
      b.act((s, at) => clearDone(s, 'a.md', DOC.replace('a very important moment', 'the hour'), at));
      b.coach(1, [1]);
      a.coach(2, [0]);
      a.receive(b.store);
      a.receive(old);
      b.receive(a.store);
      expect(a.ids()).toEqual(['a3', 'a4', 'b2']);
      expect(b.ids()).toEqual(a.ids());
      expect(a.store.outcomes.map((o) => o.outcome).sort()).toEqual(['dismissed', 'left', 'rewritten']);
    });
    test(`${clocks}: an undo stands on both, and takes its Outcome back on both`, () => {
      const [a, b] = pair(skew);
      a.coach(0, [0, 1]);
      exchange(a, b);
      a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
      exchange(a, b);
      const removed = a.store;
      b.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
      expect(b.ids()).toEqual(['a1', 'a2']);
      a.receive(b.store);
      a.receive(removed);
      b.receive(removed);
      expect([a.ids(), b.ids()]).toEqual([['a1', 'a2'], ['a1', 'a2']]);
      expect([a.store.outcomes, b.store.outcomes, a.store.removals]).toEqual([[], [], []]);
    });
  }

  test('both coached the same paragraph again: the old notes are gone, both new readings stand', () => {
    const [a, b] = pair();
    a.coach(0, [0]);
    exchange(a, b);
    a.coach(0, [1]);
    b.coach(0, [2]);
    exchange(a, b);
    expect(coachingsFor(a.store, 'a.md').map((c) => c.sayback)).toEqual(['a reads 2', 'b reads 1']);
    expect(a.ids()).toEqual(['a2', 'b1']);
  });
  test('both removed the same note: one Outcome, and one undo brings it back for good', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    hour = 1;
    b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    exchange(a, b);
    expect(a.store.outcomes).toHaveLength(1);
    a.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
    exchange(a, b);
    expect([b.ids(), b.store.outcomes, lastRemoval(b.store, 'a.md')]).toEqual([['a1', 'a2'], [], null]);
  });
  test('each took one of two notes: the paragraph does not say it reads well', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    b.act((s, at) => dismiss(s, 'a.md', 'a2', DOC, at));
    exchange(a, b);
    expect(coachingsFor(a.store, 'a.md').map((c) => [c.notes.length, c.emptied])).toEqual([[0, true]]);
  });
  test('one saw a note come and go in a paragraph that read well, the other renamed the file: it does not say it reads well', () => {
    const [a, b] = pair();
    a.coach(0, []);
    exchange(a, b);
    b.act((s) => ({ ...s, byPath: { 'a.md': coachingsFor(s, 'a.md').map((c) => ({ ...c, notes: [{ id: 'x', paragraph: c.paragraph, quote: 'before dawn', at: 1 } as StoredNote] })) } }));
    b.act((s, at) => dismiss(s, 'a.md', 'x', DOC, at));
    hour = 1;
    a.act((s) => renamePath(s, 'a.md', 'b.md'));
    exchange(a, b);
    expect(coachingsFor(a.store, 'b.md').map((c) => [c.notes.length, c.emptied])).toEqual([[0, true]]);
  });
  test('an undo on one, a new coaching of the same paragraph on the other: the note that was wanted back stands', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    exchange(a, b);
    a.coach(0, [2]);
    b.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
    exchange(a, b);
    expect(a.ids()).toEqual(['a1', 'a3']);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    a.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
    exchange(a, b);
    expect(b.ids()).toEqual(['a1', 'a3']);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    exchange(a, b);
    expect(b.ids()).toEqual(['a3']);
  });
  test('an undo swap, and its way back, stand on both', () => {
    const [a, b] = pair();
    a.coach(0, [0]);
    a.coach(0, [1]);
    exchange(a, b);
    b.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
    exchange(a, b);
    expect([a.ids(), lastUndone(a.store, 'a.md')?.coachings.length]).toEqual([['a1'], 1]);
    a.act((s, at) => redoReplacement(s, 'a.md', DOC, at));
    exchange(a, b);
    expect(b.ids()).toEqual(['a2']);
  });
  test('renamed on one, changed on the other under the old name: all of it goes where the file went', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    a.act((s) => renamePath(s, 'a.md', 'b.md'));
    a.act((s) => renamePath(s, 'b.md', 'c.md'));
    b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    b.coach(1, [0]);
    b.act((s, at) => removePath(s, 'a.md', at));
    exchange(a, b);
    expect([...leftBehind(a.store)]).toEqual([['a.md', ['c.md', 'b.md']]]);
    for (const x of [a, b]) x.settle({ 'c.md': DOC });
    exchange(a, b);
    expect([a.ids('c.md'), b.ids('c.md'), leftBehind(a.store).size]).toEqual([['a2', 'b1'], ['a2', 'b1'], 0]);
    // The undo of what was dismissed under the old name went there too.
    a.act((s, at) => undoRemoval(s, 'c.md', DOC, at));
    expect(a.ids('c.md')).toEqual(['a1', 'a2', 'b1']);
  });
  test('an undo brings a Coaching back whole, and never makes two of one', () => {
    const [a] = pair();
    const once = () => {
      const keys = [...Object.values(a.store.byPath).flat(), ...Object.values(a.store.deleted).flatMap((d) => d.coachings)].map(coachingKey);
      expect([new Set(keys).size, countNotes(merge(a.store))]).toEqual([keys.length, countNotes(a.store)]);
    };
    a.coach(0, [0, 1]);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s, at) => undoRemoval(s, 'a.md', DOC, at));
    once();
    expect([a.ids(), a.store.deleted]).toEqual([['a1', 'a2'], {}]);
    // Its file moved outside Obsidian: the undo went along.
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    a.act((s, at) => undoRemoval(s, 'b.md', DOC, at));
    once();
    expect(a.ids('b.md')).toEqual(['a1', 'a2']);
  });
  test('a name used again is another file: its notes and its undo stay with it', () => {
    const [a] = pair();
    a.coach(0, [0]);
    a.act((s) => renamePath(s, 'a.md', 'v1.md'));
    // A copy with the same text takes the old name.
    a.coach(0, [1, 2]);
    a.act((s, at) => dismiss(s, 'a.md', 'a2', DOC, at));
    a.act((s, at) => removePath(s, 'a.md', at));
    a.settle({ 'v1.md': DOC });
    expect([a.ids('v1.md'), lastRemoval(a.store, 'v1.md'), leftBehind(a.store).size]).toEqual([['a1'], null, 0]);
    a.act((s) => restorePath(s, 'a.md', DOC));
    expect([a.ids(), lastRemoval(a.store, 'a.md')?.coachings[0]?.notes[0]?.id]).toEqual([['a3'], 'a2']);
  });
  test('a name used twice and renamed twice: notes of another computer go with the file that it had', () => {
    for (const when of ['before', 'between'] as const) {
      const [a, b] = pair();
      a.coach(0, [0]);
      if (when === 'before') b.receive(a.store);
      a.act((s) => renamePath(s, 'a.md', 'zeta.md'));
      a.coach(1, [0]);
      if (when === 'between') b.receive(a.store);
      a.act((s) => renamePath(s, 'a.md', 'alpha.md'));
      // Both files hold this paragraph, so only the name can tell.
      b.coach(2, [0]);
      b.act((s, at) => dismiss(s, 'a.md', 'b1', DOC, at));
      b.coach(2, [1]);
      exchange(a, b);
      a.settle({ 'zeta.md': DOC, 'alpha.md': DOC });
      const goal = when === 'before' ? 'zeta.md' : 'alpha.md';
      const undo = a.store.removals.find((x) => x.coachings.some((c) => c.notes.some((n) => n.id === 'b1')));
      expect([when, a.ids(goal).includes('b2'), undo?.path, a.ids().length]).toEqual([when, true, goal, 0]);
    }
  });
  test('an undo of a file that is not here waits: it does not go to a later file of that name', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    b.receive(a.store);
    a.act((s) => renamePath(s, 'a.md', 'zeta.md'));
    a.coach(1, [0]);
    a.act((s) => renamePath(s, 'a.md', 'alpha.md'));
    b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    a.receive(b.store);
    const other = 'A shopping list for Thursday, with salt and string.';
    a.settle({ 'alpha.md': other });
    expect(lastRemoval(a.store, 'alpha.md')).toBeNull();
    a.settle({ 'alpha.md': other, 'zeta.md': other });
    expect(lastRemoval(a.store, 'zeta.md')?.how).toBe('dismissed');
  });
  test('an undo of a new file that took the name before the news of the move came: its words tell that it stays', () => {
    const [a, b] = pair();
    a.act((s) => renamePath(s, 'a.md', 'zeta.md'));
    b.coach(0, [0, 1]);
    b.act((s, at) => dismiss(s, 'a.md', 'b1', DOC, at));
    exchange(a, b);
    b.settle({ 'a.md': DOC, 'zeta.md': 'A shopping list for Thursday, with salt and string.' });
    expect([lastRemoval(b.store, 'a.md')?.how, lastRemoval(b.store, 'zeta.md')]).toEqual(['dismissed', null]);
  });
  test('a file comes here from a sync tool, and the news of its next move was here first: its notes go on with it', () => {
    const [a, b] = pair();
    b.coach(0, [0]);
    a.act((s) => renamePath(s, 'b.md', 'c.md'));
    b.receive(a.store);
    b.act((s, at) => removePath(s, 'a.md', at));
    b.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC, (path) => path === 'b.md'));
    b.act((s, at) => removePath(s, 'b.md', at));
    b.settle({ 'c.md': DOC });
    expect(b.ids('c.md')).toEqual(['b1']);
  });
  test('it coached the new file before it heard of the first rename: the text tells which file it is', () => {
    const [a, b] = pair();
    a.coach(0, [0]);
    a.act((s) => renamePath(s, 'a.md', 'zeta.md'));
    a.coach(1, [0]);
    a.act((s) => renamePath(s, 'a.md', 'alpha.md'));
    b.coach(1, [1]);
    a.receive(b.store);
    a.settle({ 'zeta.md': PARAGRAPHS[0] as string, 'alpha.md': PARAGRAPHS[1] as string });
    expect(a.ids('alpha.md')).toEqual(['a2', 'b1']);
  });
  test('a computer whose clock is years fast shows no note that was removed elsewhere, and makes no other show it', () => {
    const [a, b] = pair(730 * DAY);
    a.coach(0, [0, 1]);
    const early = a.store;
    b.receive(early);
    hour = 24;
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    for (let i = 0; i < 3; i++) {
      b.receive(a.store);
      b.receive(early);
      b.coach(1, [i]);
      a.receive(b.store);
      expect([a.ids(), b.ids()]).toEqual([['a2', `b${i + 1}`], ['a2', `b${i + 1}`]]);
    }
    // The undo is still there where the clock is right.
    expect(a.store.removals.some((r) => r.how === 'dismissed')).toBe(true);
  });
  test('both saw the file move outside Obsidian: no note is there twice', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    for (const x of [a, b]) {
      x.act((s, at) => removePath(s, 'a.md', at));
      x.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    }
    exchange(a, b);
    expect(a.ids('b.md')).toEqual(['a1', 'a2']);
    expect(leftBehind(a.store).size).toBe(0);
    expect(notesFor(restorePath(a.store, 'a.md', DOC), 'a.md')).toHaveLength(2);
  });
  test('it came back to its old place, and one saw that before it had the notes: each is there once, and none that was dismissed there', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    exchange(a, b);
    a.act((s) => renamePath(s, 'b.md', 'a.md'));
    b.act((s) => restorePath(s, 'a.md', DOC));
    b.act((s, at) => dismiss(s, 'a.md', b.ids()[0] as string, DOC, at));
    exchange(a, b);
    for (const x of [a, b]) x.act(joinCopies);
    exchange(a, b);
    expect([a.ids(), b.ids()]).toEqual([['a2'], ['a2']]);
  });
  test('the file at the new place went after the old one was back: its notes come back, not their copies', () => {
    const [a] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    a.act((s) => restorePath(s, 'a.md', DOC));
    a.act((s, at) => dismiss(s, 'a.md', a.ids()[0] as string, DOC, at));
    a.act((s, at) => removePath(s, 'b.md', at));
    a.act(joinCopies);
    expect(a.ids()).toEqual(['a2']);
    // The other file can come back too, and then has the copies.
    expect(notesFor(restorePath(a.store, 'b.md', DOC), 'b.md')).toHaveLength(1);
  });
  test('two names for one file, and then one name again: what one computer replaced there does not stand as a copy', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    exchange(a, b);
    a.act((s) => renamePath(s, 'b.md', 'c.md'));
    a.coach(0, [0], 'c.md');
    b.act((s) => restorePath(s, 'a.md', DOC));
    b.act((s) => renamePath(s, 'a.md', 'c.md'));
    exchange(a, b);
    for (const x of [a, b]) x.act(joinCopies);
    exchange(a, b);
    expect([a.ids('c.md'), b.ids('c.md')]).toEqual([['a3'], ['a3']]);
  });
  test('a copy joined a newer Coaching of the same words, and then its original came: the note is there once', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => removePath(s, 'a.md', at));
    a.act((s) => adoptMoved(s, 'a.md', 'b.md', DOC));
    exchange(a, b);
    a.coach(0, [2]);
    a.act((s) => restorePath(s, 'a.md', DOC));
    expect(a.ids()).toHaveLength(3);
    b.act((s) => renamePath(s, 'b.md', 'a.md'));
    b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    exchange(a, b);
    for (const x of [a, b]) x.act(joinCopies);
    exchange(a, b);
    expect([a.ids(), b.ids()]).toEqual([['a2', 'a3'], ['a2', 'a3']]);
  });
  test('one text in many new files: a copy of a copy comes back with its file, though the copy between was put away', () => {
    const [a] = pair();
    a.coach(0, [0, 1]);
    const move = (from: string, to: string) => {
      a.act((s, at) => removePath(s, from, at));
      a.act((s) => adoptMoved(s, from, to, DOC));
    };
    move('a.md', 'b.md');
    // a.md has the copies. The next file takes those, and leaves copies of them.
    a.act((s) => adoptMoved(s, 'a.md', 'c.md', DOC));
    a.act((s) => renamePath(s, 'b.md', 'c.md'));
    a.act(joinCopies);
    expect(a.ids('c.md')).toEqual(['a1', 'a2']);
    a.act((s) => restorePath(s, 'a.md', DOC));
    a.act(joinCopies);
    expect(a.ids()).toHaveLength(2);
    // Both removed where the originals are: then no copy of any kind brings them back.
    a.act((s, at) => removePath(s, 'a.md', at));
    for (const id of ['a1', 'a2']) a.act((s, at) => dismiss(s, 'c.md', id, DOC, at));
    a.act((s) => restorePath(s, 'a.md', DOC));
    expect(a.ids()).toEqual([]);
  });
  test('deleted on one while the other dismissed a note: the file comes back without that note', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    b.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    hour = 1;
    a.act((s, at) => removePath(s, 'a.md', at));
    exchange(a, b);
    expect(a.ids()).toEqual([]);
    a.act((s) => restorePath(s, 'a.md', DOC));
    expect(a.ids()).toEqual(['a2']);
    // Deleted again weeks later, it waits for 30 days again.
    hour = 24 * 25;
    a.act((s, at) => removePath(s, 'a.md', at));
    hour = 24 * 50;
    expect(notesFor(restorePath(loadStore(a.store, a.time()), 'a.md', DOC), 'a.md')).toHaveLength(1);
  });
  test('a computer that was away for three years brings its notes, and none that was removed', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    b.coach(1, [0]);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    hour = 24 * 1100;
    a.store = loadStore(a.store, a.time());
    exchange(a, b);
    expect([a.ids(), b.ids()]).toEqual([['a2', 'b1'], ['a2', 'b1']]);
  });
});

describe('a computer that still has 0.3.0', () => {
  /** What 0.3.0 keeps of a store it opens and saves. */
  const by030 = (s: NoteStore): NoteStore => {
    // It drops the Removals past 50 and past 30 days, and with them what they tell.
    const { gone: _g, moved: _m, ...rest } = JSON.parse(JSON.stringify(s)) as NoteStore;
    return rest as NoteStore;
  };
  const strip = (s: NoteStore): NoteStore => JSON.parse(JSON.stringify(s), (k, v: unknown) => (['v', 'w', 'id'].includes(k) && typeof v === 'string' && /^\w{9}-/.test(v) ? undefined : v)) as NoteStore;
  const takes = (x: Computer, s: NoteStore, held?: ReturnType<typeof heldIn>) => {
    x.store = mergeUnstamped(x.store, loadStore(s, x.time()), held);
  };
  test('what it removed long ago stays removed, though it has forgotten the removal', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    a.coach(1, [0]);
    a.coach(2, [0]);
    const held = heldIn(a.store, a.clock);
    let old = loadStore(by030(a.store), a.time());
    old = dismiss(old, 'a.md', 'a1', DOC, a.time());
    old = dismiss(old, 'a.md', 'a3', DOC, a.time());
    old = { ...removePath({ ...old, byPath: { 'a.md': old.byPath['a.md']!.slice(0, -1), 'gone.md': old.byPath['a.md']!.slice(-1) } }, 'gone.md', a.time()), removals: [], deleted: {} };
    // Of what came after that file was written it can say nothing.
    b.receive(a.store);
    b.coach(1, [1]);
    a.receive(b.store);
    takes(a, by030(old), held);
    expect(a.ids()).toEqual(['a2', 'b1']);
    // An undo here is later. The same old file again does not take it back.
    const was = a.store;
    a.act((s) => ({ ...s, byPath: { 'a.md': [...coachingsFor(s, 'a.md'), ...coachingsFor(b.store, 'a.md').filter((c) => c.notes.some((n) => n.id === 'a4'))] } }));
    expect(a.ids()).toContain('a4');
    takes(a, by030(old), held);
    expect(a.ids()).toContain('a4');
    expect(was.gone['n:a4']).toBeDefined();
  });
  test('what was removed here and brought back there is back, once', () => {
    const [a] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    const held = heldIn(a.store, a.clock);
    const old = by030(undoRemoval(loadStore(by030(a.store), a.time()), 'a.md', DOC, a.time()));
    takes(a, old, held);
    expect(a.ids()).toEqual(['a1', 'a2']);
    hour = 1;
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    takes(a, old, held);
    expect(a.ids()).toEqual(['a2']);
  });
  test('it removed a note and brought it back: the note is there, whichever of its files was read between', () => {
    for (const sawOurs of [false, true]) {
      const [a, b] = pair();
      a.coach(0, [0, 1]);
      const held = sawOurs ? heldIn(a.store, a.clock) : undefined;
      const clean = (s: NoteStore) => by030(sawOurs ? s : strip(s));
      const before = loadStore(clean(a.store), a.time());
      takes(b, clean(before), held);
      hour = 1;
      const without = dismiss(before, 'a.md', 'a1', DOC, b.time());
      takes(b, clean(without), held);
      expect(b.ids()).toEqual(['a2']);
      hour = 2;
      takes(b, clean(undoRemoval(without, 'a.md', DOC, b.time())), held);
      expect([sawOurs, b.ids()]).toEqual([sawOurs, ['a1', 'a2']]);
    }
  });
  test('its removal is as old as its file, not as old as the reading: an undo elsewhere stands', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1]);
    exchange(a, b);
    const held = heldIn(a.store, a.clock);
    const old = { ...by030(dismiss(loadStore(by030(a.store), a.time()), 'a.md', 'a1', DOC, a.time())), removals: [] };
    hour = 1;
    takes(a, old, held);
    a.act((s) => ({ ...s, byPath: b.store.byPath }));
    expect(a.ids()).toEqual(['a1', 'a2']);
    hour = 2;
    takes(b, old, held);
    exchange(a, b);
    expect([a.ids(), b.ids()]).toEqual([['a1', 'a2'], ['a1', 'a2']]);
  });
  test('what it adds and what it removes both arrive; what was removed here does not return', () => {
    const [a, b] = pair();
    a.coach(0, [0, 1, 2]);
    a.act((s, at) => dismiss(s, 'a.md', 'a2', DOC, at));
    b.store = loadStore(by030(a.store), b.time());
    hour = 1;
    a.act((s, at) => dismiss(s, 'a.md', 'a3', DOC, at));
    let old = dismiss(b.store, 'a.md', 'a1', DOC, b.time());
    b.store = old;
    b.coach(1, [0]);
    old = strip(by030(b.store));
    takes(a, old);
    const once = a.store;
    expect(a.ids()).toEqual(['b1']);
    takes(a, old);
    expect(a.store).toEqual(once);
  });
  test('a file it renamed or deleted keeps its notes there', () => {
    const [a] = pair();
    a.coach(0, [0]);
    takes(a, by030(renamePath(a.store, 'a.md', 'b.md')));
    expect([a.ids(), a.ids('b.md')]).toEqual([[], ['a1']]);
    takes(a, by030(removePath(a.store, 'b.md', a.time())));
    expect([a.ids('b.md'), Object.keys(a.store.deleted)]).toEqual([[], ['b.md']]);
  });
  test('data saved by 0.3.0 is not changed by loading and merging it', () => {
    const [a] = pair();
    a.coach(0, [0, 1]);
    a.act((s, at) => dismiss(s, 'a.md', 'a1', DOC, at));
    const old = loadStore(strip(by030(a.store)), a.time());
    const s = merge(old, old);
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['a2']);
    expect([s.removals.length, s.outcomes.length]).toEqual([1, 1]);
    expect(notesFor(undoRemoval(s, 'a.md', DOC, a.time()), 'a.md')).toHaveLength(2);
  });
});

test('two equal Outcomes of 0.3.0 are two, and one can be withdrawn', () => {
  const o = { at: START, source: 'own', family: 'presence', level: 'idea', outcome: 'rewritten', delta: 0 } as const;
  const old = merge(loadStore({ byPath: {}, outcomes: [o, o], removals: [] }, START));
  expect(old.outcomes).toHaveLength(2);
  const { store } = stamp(old, { ...old, outcomes: old.outcomes.slice(1) }, new Clock('a', () => START + 1), OUTCOME_LIMIT);
  expect(merge(store, old).outcomes).toHaveLength(1);
});

test('the oldest Outcomes make room without a trace', () => {
  const outcome = (i: number) => ({ note: `n${i}`, at: START + i, source: 'own', family: 'presence', level: 'idea', outcome: 'left', delta: 0 }) as const;
  const s = { ...emptyStore(), outcomes: [0, 1, 2].map(outcome) };
  const { store } = stamp(s, { ...s, outcomes: [1, 2, 3].map(outcome) }, new Clock('a', () => START + 9), 3);
  expect(store.gone).toEqual({});
});

// ---------------------------------------------------------------------------
// Random histories. Each computer acts by itself and now and then gets what
// another had, new or long out of date.

function random(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

/** Each time a note went or came back, with what its computer knew then. */
interface Event { note: string; back: boolean; knew: Set<number> }

function history(seed: number, count: 2 | 3) {
  const pick = random(seed);
  const all = computers(...[0, -2 * DAY, 5 * DAY].slice(0, count));
  const docs = [DOC, DOC.replace('before dawn', 'at first light').replace('on the far wall', 'on the quay'), PARAGRAPHS.slice(1).join('\n\n')];
  const events: Event[] = [];
  const knows = new Map(all.map((c) => [c, new Set<number>()]));
  const letters: { store: NoteStore; knew: Set<number> }[] = [];
  const present = (s: NoteStore) => new Set([...Object.values(s.byPath).flat(), ...Object.values(s.deleted).flatMap((d) => d.coachings)].flatMap((c) => c.notes.map((n) => n.id)));
  const made = new Set<string>();
  for (let step = 0; step < 40; step++) {
    hour += pick(3);
    const c = all[pick(count)] as Computer;
    const knew = knows.get(c) as Set<number>;
    if (pick(4) === 0 && letters.length) {
      const letter = letters[pick(letters.length)] as (typeof letters)[number];
      c.receive(letter.store);
      for (const e of letter.knew) knew.add(e);
      continue;
    }
    const before = present(c.store);
    const paths = ['a.md', 'b.md', 'c.md'];
    const path = paths[pick(3)] as string;
    const other = paths.filter((p) => p !== path)[pick(2)] as string;
    const doc = docs[pick(3)] as string;
    const what = pick(12);
    if (what < 3) c.coach(pick(3), [0, 1, 2].filter(() => pick(2)), path, doc);
    else c.act((s, at) => {
      const notes = notesFor(s, path);
      if (what < 5) return notes.length ? dismiss(s, path, (notes[pick(notes.length)] as StoredNote).id, doc, at) : s;
      if (what === 5) return clearDone(s, path, doc, at);
      if (what === 6 || what === 7) return undoRemoval(s, path, doc, at);
      if (what === 8) return redoReplacement(s, path, doc, at);
      if (what === 9) return renamePath(s, path, other);
      if (what === 10) return followMoves(s, path, new Map(paths.filter(() => pick(2)).map((p) => [p, doc])));
      return s.deleted[path] ? restorePath(s, path, doc) : pick(2) ? removePath(s, path, at) : adoptMoved(removePath(s, path, at), path, other, doc);
    });
    const after = present(c.store);
    const note = (id: string, back: boolean) => {
      events.push({ note: id, back, knew: new Set(knew) });
      knew.add(events.length - 1);
    };
    for (const id of before) if (!after.has(id)) note(id, false);
    for (const id of after) if (!before.has(id)) {
      made.add(id);
      note(id, true);
    }
    const standing = [...Object.values(c.store.byPath).flat(), ...Object.values(c.store.deleted).flatMap((d) => d.coachings)];
    for (const keys of [standing.filter((x) => !x.stray).map(coachingKey), standing.flatMap((x) => x.notes.map((n) => n.id))]) expect([seed, step, new Set(keys).size]).toEqual([seed, step, keys.length]);
    letters.push({ store: c.store, knew: new Set(knew) });
  }
  return { all, letters, events, present, pick };
}

describe('random histories', () => {
  for (const count of [2, 3] as const) {
    test(`${count} computers: any order, any repeats, the same store`, () => {
      let compared = 0;
      for (let seed = 1; seed <= 250; seed++) {
        const { all, letters, pick } = history(seed * 7919, count);
        const final = merge(...all.map((c) => c.store));
        const shuffled = [...all, ...all].map((c) => c.store).sort(() => pick(3) - 1);
        expect(shuffled.reduce((x, y) => merge(x, y))).toEqual(final);
        // Old files too, in between and after.
        const withOld = [...shuffled, ...Array.from({ length: 6 }, () => (letters[pick(letters.length)] as { store: NoteStore }).store)].sort(() => pick(3) - 1);
        expect(withOld.reduce((x, y) => merge(x, y))).toEqual(final);
        const [x, y, z] = [0, 1, 2].map(() => (letters[pick(letters.length)] as { store: NoteStore }).store) as [NoteStore, NoteStore, NoteStore];
        expect(merge(x, y)).toEqual(merge(y, x));
        expect(merge(merge(x, y), z)).toEqual(merge(x, merge(y, z)));
        expect(merge(x, x)).toEqual(merge(x));
        expect(missingFrom(final, merge(final, x))).toBeNull();
        compared++;
      }
      expect(compared).toBe(250);
    });
    test(`${count} computers: no note is lost, none returns, each undo counts`, () => {
      const seen = { stay: 0, gone: 0, open: 0 };
      for (let seed = 1; seed <= 250; seed++) {
        const { all, events, present } = history(seed * 104729, count);
        const final = present(merge(...all.map((c) => c.store)));
        for (const id of new Set(events.map((e) => e.note))) {
          const own = events.map((e, i) => ({ ...e, i })).filter((e) => e.note === id);
          // The one that knew of all the others had the last word. If none did, the two were at the same time.
          const last = own.find((e) => own.every((o) => o === e || e.knew.has(o.i)));
          if (!last) seen.open++;
          else {
            expect([seed, id, final.has(id)]).toEqual([seed, id, last.back]);
            seen[last.back ? 'stay' : 'gone']++;
          }
        }
      }
      expect(Math.min(seen.stay, seen.gone)).toBeGreaterThan(500);
    });
    test(`${count} computers: the changes a computer wrote down, in any order, are its store`, () => {
      for (let seed = 1; seed <= 150; seed++) {
        const { all, pick } = history(seed * 15485863, count);
        for (const c of all) expect(merge(...[...c.changes, ...c.changes.slice(0, 5)].sort(() => pick(3) - 1))).toEqual(merge(c.store));
      }
    });
  }
});

test('random: names are used again and again, all files hold the same text, and each note is where its file is', () => {
  let followed = 0;
  let undone = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const pick = random(seed * 6151);
    const [a, b] = pair([0, -2 * DAY, 5 * DAY][pick(3)]);
    const names = ['a.md', 'b.md', 'c.md', 'd.md'];
    /** Each file by a number that it keeps, with its name now. */
    let files = new Map<number, string>();
    let away = files;
    const home = new Map<string, number>();
    const dismissed = new Map<string, number>();
    let made = 0;
    const at = (x: Computer, vault: Map<number, string>) => {
      const all = [...vault];
      const [file, path] = all[pick(all.length)] as [number, string];
      const had = new Set(x.ids(path));
      if (pick(3) === 0 && had.size) {
        const id = [...had][pick(had.size)] as string;
        x.act((s, now) => dismiss(s, path, id, DOC, now));
        home.delete(id);
        dismissed.set(id, file);
        return;
      }
      x.coach(pick(3), [pick(3)], path);
      for (const id of had) if (!x.ids(path).includes(id)) home.delete(id);
      for (const id of x.ids(path)) if (!had.has(id)) home.set(id, file);
    };
    for (let step = 0; step < 25; step++) {
      hour++;
      const free = names.filter((n) => ![...files.values()].includes(n));
      const what = pick(5);
      if (!files.size || (what === 0 && free.length > 1)) {
        // Each file has notes from the start: of a file without any, a rename leaves no trace.
        const path = free[pick(free.length)] as string;
        files = new Map(files).set(++made, path);
        at(a, new Map([[made, path]]));
      }
      else if (what < 3 && free.length) {
        const [file, from] = [...files][pick(files.size)] as [number, string];
        const to = free[pick(free.length)] as string;
        files = new Map(files).set(file, to);
        a.act((s) => renamePath(s, from, to));
      } else at(a, files);
      // The other computer got the files and the notes at one time, and then works alone.
      if (step === 12) {
        away = files;
        b.receive(a.store);
      }
      if (step > 12 && pick(3) === 0) at(b, away);
    }
    exchange(a, b);
    // A coaching that stands in for another took these away. All the others must be in their own file.
    const gone = new Set(Object.keys(a.store.gone));
    const texts = Object.fromEntries([...files.values()].map((p) => [p, DOC]));
    for (const x of [a, b]) x.settle(texts);
    exchange(a, b);
    for (const x of [a, b]) for (const path of names) {
      for (const id of x.ids(path)) {
        if (!home.has(id)) continue;
        expect([seed, id, path]).toEqual([seed, id, files.get(home.get(id) as number) ?? 'nowhere']);
        if (id.startsWith('b')) followed++;
      }
      for (const r of x.store.removals.filter((q) => q.path === path && q.how === 'dismissed')) for (const n of r.coachings.flatMap((c) => c.notes)) {
        expect([seed, n.id, path]).toEqual([seed, n.id, files.get(dismissed.get(n.id) as number) ?? 'nowhere']);
        if (n.id.startsWith('b')) undone++;
      }
    }
    for (const [id, file] of home) {
      if (gone.has(`n:${id}`)) continue;
      expect([seed, id, a.ids(files.get(file) ?? 'nowhere').includes(id)]).toEqual([seed, id, true]);
    }
  }
  expect([followed > 300, undone > 50]).toEqual([true, true]);
});

test('ten thousand dismissals are remembered: what else leaves the store takes none of their room', () => {
  const [a] = computers(0) as [Computer];
  for (let i = 0; i < 60; i++) {
    a.coach(1, [0]);
    a.act((s, at) => dismiss(s, 'a.md', `a${i + 1}`, DOC, at));
  }
  // The Removals past 50 left by themselves. An offline computer can still have them, and they do not come to more than 50 again.
  expect([a.store.removals.length, Object.keys(a.store.gone).filter((k) => k.startsWith('r:'))]).toEqual([50, []]);
  const others = Object.fromEntries(Array.from({ length: 9000 }, (_, i) => [`o:${i}`, `${(START + i).toString(36).padStart(9, '0')}-a`]));
  const notes = Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [`n:x${i}`, `${(START - i).toString(36).padStart(9, '0')}-a`]));
  expect(Object.keys(tidy({ ...emptyStore(), gone: { ...others, ...notes } }, START).gone)).toHaveLength(19_000);
});

test('marks are long enough: 5,000 notes here and 5,000 others in the file meet less than once in a million', () => {
  const [a] = computers(0) as [Computer];
  a.coach(0, [0]);
  const marks = heldIn(a.store, a.clock).has.length / 2;
  const pairs = (5000 * 1.33) ** 2;
  expect(pairs / 36 ** marks).toBeLessThan(1e-6);
});

test('ten thousand removals are remembered, and the oldest makes room', () => {
  const gone = Object.fromEntries(Array.from({ length: 10_002 }, (_, i) => [`n:${i}`, `${(START + i).toString(36).padStart(9, '0')}-a`]));
  const kept = tidy({ ...emptyStore(), gone }, START + 4000 * DAY).gone;
  expect([Object.keys(kept).length, 'n:1' in kept, 'n:2' in kept]).toEqual([10_000, false, true]);
});
