import { describe, expect, test } from 'bun:test';
import { asidesOf, isAwayAs } from '../src/asides';
import type { Aside } from '../src/asides';
import { coachParagraph } from '../src/coach';
import { groupStatus, groupsFor, marksFor } from '../src/marks';
import { Clock, merge, stamp } from '../src/merge';
import { OUTCOME_LIMIT, clearDone, isFresh, coachingsShown, describeDone, describeRemoval, describeReturn, dismiss, donePart, emptyStore, lastRemoval, loadStore, adoptMoved, notesFor, putCoaching, readStore, removePath, renamePath, restorePath, joinCopies, undoRemoval } from '../src/store';
import type { Coaching, NoteStore, StoredNote } from '../src/store';

const P = 'My father kept the seeds in a tin. He wrote the names on old gas bills. The lid was from another tin.';
const Q = 'नदी के किनारे एक पुराना घर था। उसमें कोई नहीं रहता था। हर शाम एक दीया जलता था।';
const DOC = `${P}\n\n${Q}\n`;
const claim = (severity: 'primary' | 'secondary', claim: string, quote: string, more = {}) => ({ level: 'line' as const, family: 'economy', severity, claim, quote, ...more });
const small = claim('secondary', 'The lid is never used again.', 'The lid was from another tin.');
const hindi = claim('secondary', 'यह वाक्य पहले वाले को दोहराता है।', 'उसमें कोई नहीं रहता था।');

describe('what else the reader noticed', () => {
  const run = async (claims: unknown[], notes: unknown[] = [], paragraph = P, original?: (q: string) => string | null) => {
    const asked: number[] = [];
    const r = await coachParagraph({ chat: async (make) => { asked.push((await make()).messages.length); return asked.length === 1 ? { sayback: 's', job: 'j', claims } : notes.shift(); } }, { find: () => [], cards: new Map(), families: [] }, { title: 't', before: '', paragraph, ...(original ? { original } : {}) });
    return { ...r, asked: asked.length };
  };
  const good = { source: 'own', quote: 'the seeds in a tin', diagnosis: 'd', move: 'Cut it.', check: '' };
  const bad = { ...good, quote: 'nowhere' };
  test('a secondary claim is kept with its words, and costs no request', async () => {
    const r = await run([claim('primary', 'main', 'He wrote'), small], [good]);
    expect(r.asked).toBe(2);
    expect(r.notes.map((n) => n.claim)).toEqual(['main']);
    expect(r.asides).toEqual([{ id: r.asides[0]?.id ?? '', claim: small.claim, quote: small.quote, family: 'economy', level: 'line' }]);
    expect(r.unshown).toBe(0);
  });
  test('a main claim whose note is refused twice is not lost either, and says what it is', async () => {
    const r = await run([claim('primary', 'main', 'He wrote'), small], [bad, bad]);
    expect(r.notes).toEqual([]);
    expect(r.asides.map((a) => [a.claim, a.isMain])).toEqual([[small.claim, undefined], ['main', true]]);
  });
  test('one that has no single place, writes for the writer, or is broken is counted and not shown', async () => {
    const r = await run([claim('secondary', 'c', 'tin'), claim('secondary', 'c', 'not there'), claim('secondary', 'c', ''), claim('secondary', 'Change it to "He never threw one away in his life."', 'The lid'), { severity: 'secondary' }, claim('secondary', 'x'.repeat(5000), 'The lid')]);
    expect([r.asides.length, r.unshown]).toEqual([0, 6]);
  });
  test('a server that does not keep to the schema: no more than eight, one of each, and a level that can be drawn', () => {
    expect(asidesOf([small, small], P).asides).toHaveLength(1);
    const many = asidesOf(Array.from({ length: 50 }, (_, i) => ({ ...small, claim: `c${i}` })), P);
    expect([many.asides.length, many.unshown]).toEqual([8, 42]);
    expect(asidesOf([{ ...small, level: 'word', family: 7 } as unknown as typeof small], P).asides[0]).toMatchObject({ level: 'line', family: '' });
  });
  test('its words are those in the note, where a comment stands between them', async () => {
    expect((await run([small], [], P, (q) => `${q}!`)).asides[0]?.quote).toBe(`${small.quote}!`);
    expect((await run([small], [], P, () => null)).unshown).toBe(1);
  });
  test('Hindi', async () => {
    expect((await run([hindi], [], Q)).asides.map((a) => a.quote)).toEqual([hindi.quote]);
  });
});

const NOTE: StoredNote = { id: 'n1', paragraph: P, quote: 'the seeds in a tin', source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'economy', level: 'line', offered: [], at: 1 };
const two = asidesOf([small, claim('secondary', 'The bills have no year.', 'old gas bills')], P).asides;
const [LID, BILLS] = two as [Aside, Aside];
let time = Date.UTC(2026, 11, 1);
class PC {
  store: NoteStore = emptyStore();
  clock: Clock;
  constructor(name: string) { this.clock = new Clock(name, () => ++time); }
  act(f: (s: NoteStore) => NoteStore) { this.store = stamp(this.store, f(this.store), this.clock, OUTCOME_LIMIT).store; return this; }
  take(o: PC) { const got = loadStore(JSON.parse(JSON.stringify(o.store)), time); this.store = merge(this.store, got); this.clock.see(this.store); return this; }
  coach(id: string, more: Partial<Coaching> = {}, path = 'a.md', doc = DOC) { return this.act((s) => putCoaching(s, path, doc, { id, paragraph: P, sayback: 's', job: '', at: ++time, notes: [{ ...NOTE, id: `n${id}` }], asides: two, ...more }, time)); }
  dismiss(a: string, path = 'a.md') { return this.act((s) => dismiss(s, path, a, DOC, ++time)); }
  undo(path = 'a.md', doc = DOC) { return this.act((s) => undoRemoval(s, path, doc, ++time)); }
  seen(path = 'a.md') { return coachingsShown(this.store, path).map((c) => c.asides?.map((a) => a.quote).sort()); }
}
const BOTH = [[small.quote, 'old gas bills'].sort()];

describe('taken away and brought back', () => {
  test('dismissed: away for good, the other one and the note stay, and undo brings it back', () => {
    const a = new PC('aaaaaa').coach('1');
    expect(a.seen()).toEqual(BOTH);
    a.dismiss(LID.id);
    expect(a.seen()).toEqual([['old gas bills']]);
    expect(notesFor(a.store, 'a.md')).toHaveLength(1);
    const last = lastRemoval(a.store, 'a.md');
    expect(last && [describeRemoval(last), describeReturn(last)]).toEqual([`Dismissed “${small.quote}”`, `“${small.quote}”`]);
    a.undo();
    expect([a.seen(), lastRemoval(a.store, 'a.md')]).toEqual([BOTH, null]);
    expect(a.dismiss(LID.id).seen()).toEqual([['old gas bills']]);
  });
  test('it stays away after a restart, a rename, and a new reading that says the same', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id);
    a.store = loadStore(JSON.parse(JSON.stringify(a.store)), time);
    a.act((s) => renamePath(s, 'a.md', 'b.md'));
    expect(a.seen('b.md')).toEqual([['old gas bills']]);
    expect(a.coach('2', {}, 'b.md').seen('b.md')).toEqual([['old gas bills']]);
    // Step by step back: the older reading, then what was dismissed.
    expect(a.undo('b.md').seen('b.md')).toEqual([['old gas bills']]);
    expect(a.undo('b.md').seen('b.md')).toEqual(BOTH);
  });
  test('it stays away when the file is deleted and comes back, or was moved outside Obsidian', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id).act((s) => removePath(s, 'a.md', ++time));
    const b = new PC('aaaaaa').take(a);
    expect(a.act((s) => restorePath(s, 'a.md', DOC)).seen()).toEqual([['old gas bills']]);
    expect(b.act((s) => adoptMoved(s, 'a.md', 'c.md', DOC)).seen('c.md')).toEqual([['old gas bills']]);
  });
  test('a copy whose reading was removed keeps only the note that stands, not what else that reading said', () => {
    const store: NoteStore = { ...emptyStore(), gone: { 'c:1': '1' }, deleted: { 'a.md': { at: 1, coachings: [{ id: '1~x', paragraph: P, sayback: 's', job: '', at: 1, notes: [{ ...NOTE, id: 'n1~x' }], asides: two, unshown: 1 }] } } } as NoteStore;
    const back = restorePath(store, 'a.md', DOC).byPath['a.md'] ?? [];
    expect(back.map((c) => [c.carried, c.sayback, c.notes.length, c.asides, c.unshown])).toEqual([[true, '', 1, undefined, undefined]]);
  });
  test('after all are dismissed, it does not say that the paragraph reads well', () => {
    const a = new PC('aaaaaa').coach('1', { notes: [] }).dismiss(LID.id).dismiss(BILLS.id);
    expect(groupsFor(coachingsShown(a.store, 'a.md'), DOC).map(groupStatus)).toEqual(['No notes left.']);
  });
  test('two computers, in each order: both dismissals stay, and a later undo counts', () => {
    const a = new PC('aaaaaa').coach('1');
    const b = new PC('bbbbbb').take(a);
    const old = new PC('cccccc').take(a);
    a.dismiss(LID.id);
    b.dismiss(BILLS.id);
    for (const [x, y] of [[a, b], [b, a]] as const) expect(new PC('dddddd').take(x).take(y).take(old).take(x).seen()).toEqual([[]]);
    a.take(b);
    b.take(a).undo();
    expect([b.seen(), a.take(old).take(b).take(old).seen()]).toEqual([b.seen(), b.seen()]);
    expect(b.seen()[0]).toHaveLength(1);
  });
  test('both computers dismiss the same one: one undo is enough, and the other has nothing left to undo', () => {
    const a = new PC('aaaaaa').coach('1');
    const b = new PC('bbbbbb').take(a).dismiss(LID.id);
    a.dismiss(LID.id).take(b).undo();
    expect([a.seen(), lastRemoval(a.store, 'a.md')]).toEqual([BOTH, null]);
  });
  test('what was dismissed from a reading that is not here now is not offered: it would do nothing that shows', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id).coach('2', { asides: [] });
    const { store } = a;
    expect(lastRemoval({ ...store, removals: store.removals.filter((r) => r.how !== 'replaced') }, 'a.md')).toBeNull();
  });
  test('dismissing one leaves no act that a version without Asides would offer to undo; here the way back stays', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id);
    expect(a.store.removals).toEqual([]);
    expect(a.undo().seen()).toEqual(BOTH);
    const edited = DOC.replace(small.quote, 'It had no lid.');
    a.act((s) => clearDone(s, 'a.md', edited, ++time));
    expect([a.store.removals, a.seen()]).toEqual([[], [['old gas bills']]]);
    // An act of its own, later than one with notes: first this comes back, then that.
    const b = new PC('bbbbbb').coach('1').act((s) => dismiss(s, 'a.md', 'n1', DOC, ++time)).dismiss(LID.id).undo();
    expect([b.seen(), notesFor(b.store, 'a.md').length, notesFor(b.undo().store, 'a.md').length]).toEqual([BOTH, 0, 1]);
  });
  test('a version without Asides brought the notes of a clearing back: the Aside can still come back here', () => {
    const doc = DOC.replace(small.quote, 'It had no lid.').replace('the seeds in a tin', 'beans');
    const a = new PC('aaaaaa').coach('1').act((s) => clearDone(s, 'a.md', doc, ++time));
    const { gone } = a.store;
    a.undo('a.md', doc);
    a.store = { ...a.store, gone: Object.fromEntries(Object.entries({ ...a.store.gone, ...gone }).filter(([k]) => /^[ac]:/.test(k))) };
    expect([a.seen(), notesFor(a.store, 'a.md').length]).toEqual([[['old gas bills']], 1]);
    expect(a.undo('a.md', doc).seen()).toEqual(BOTH);
  });
  test('two computers cleared the same, and a version without Asides undid one of them: the Aside can still come back', () => {
    const doc = DOC.replace(small.quote, 'It had no lid.').replace('the seeds in a tin', 'beans');
    const a = new PC('aaaaaa').coach('1');
    const b = new PC('bbbbbb').take(a).act((s) => clearDone(s, 'a.md', doc, ++time));
    a.act((s) => clearDone(s, 'a.md', doc, ++time)).take(b).undo('a.md', doc);
    a.store = { ...a.store, gone: Object.fromEntries(Object.entries(a.store.gone).filter(([k]) => !k.startsWith('b:'))) };
    expect([a.seen(), a.store.removals.length]).toEqual([[['old gas bills']], 1]);
    expect(a.undo('a.md', doc).seen()).toEqual(BOTH);
  });
  test('cleared, then the file was moved outside Obsidian and is back at its old place: it is cleared there too', () => {
    const doc = DOC.replace(small.quote, 'It had no lid.').replace('the seeds in a tin', 'beans');
    const a = new PC('aaaaaa').coach('0', { paragraph: Q, asides: [], notes: [] }).coach('1').act((s) => clearDone(s, 'a.md', doc, ++time));
    a.act((s) => removePath(s, 'a.md', ++time)).act((s) => adoptMoved(s, 'a.md', 'b.md', doc));
    expect(a.seen('b.md')).toEqual([[], ['old gas bills']]);
    a.act((s) => restorePath(s, 'a.md', doc)).act(joinCopies);
    expect([a.seen(), a.seen('b.md')]).toEqual([[[], ['old gas bills']], [[], ['old gas bills']]]);
  });
  test('no more is remembered than one short code for each', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id).undo().dismiss(LID.id);
    expect(Object.keys(a.store.gone).filter((k) => k.endsWith(LID.id))).toHaveLength(2);
    expect(isAwayAs(a.store, LID.id)).toBe(true);
  });
});

describe('a paragraph is split, or a sentence moves', () => {
  const [A, B] = ['My father kept the seeds in a tin.', 'He wrote the names on old gas bills. The lid was from another tin.'];
  const split = `${A}\n\n${B}\n\n${Q}\n`;
  const tin = claim('secondary', 'A tin of what size?', 'in a tin');
  const all = asidesOf([small, tin], P).asides;
  const panel = (a: PC, doc: string) => groupsFor(coachingsShown(a.store, 'a.md'), doc).map((g) => [g.coaching.paragraph.slice(0, 9), ...g.asides.map((x) => x.note.quote)]);
  const half = (a: PC, paragraph: string, doc: string, claims: Parameters<typeof asidesOf>[0]) => a.coach('2', { paragraph, notes: [], asides: asidesOf(claims, paragraph).asides }, 'a.md', doc);
  const before = () => new PC('aaaaaa').coach('1', { notes: [], asides: all });
  test('the half that the older reading is not at is read: its things are not there twice, and undo brings the older one back', () => {
    const a = half(before(), A, split, [tin]);
    expect(panel(a, split)).toEqual([['My father', 'in a tin'], ['My father', small.quote]]);
    const last = lastRemoval(a.store, 'a.md');
    expect(last && describeRemoval(last)).toBe('The new coaching replaced 1 older note');
    expect(panel(a.undo('a.md', split), split)).toEqual([['My father', 'in a tin', small.quote]]);
  });
  test('the other half is read: what stands in the half that nobody read again stays, and says that it is old', () => {
    const a = half(before(), B, split, [small]);
    expect(panel(a, split)).toEqual([['My father', 'in a tin'], ['He wrote ', small.quote]]);
    const shown = coachingsShown(a.store, 'a.md');
    expect(groupsFor(shown, split).map(groupStatus)).toEqual(['Read before the text changed.', 'No main notes.']);
    expect(marksFor(shown, split, null).badges).toHaveLength(1);
    expect(isFresh(a.store, 'a.md', A)).toBe(false);
    // Dismissed, nothing is left of it. Read, it is replaced.
    expect(panel(new PC('bbbbbb').take(a).dismiss(all.find((x) => x.quote === 'in a tin')?.id ?? ''), split)).toEqual([['He wrote ', small.quote]]);
    expect(panel(half(a, A, split, []), split)).toEqual([['My father'], ['He wrote ', small.quote]]);
  });
  test('a sentence moves to the next paragraph, and that one is read', () => {
    const doc = `${P.replace(` ${small.quote}`, '')}\n\n${Q} ${small.quote}\n`;
    const a = half(before(), `${Q} ${small.quote}`, doc, [small]);
    expect(panel(a, doc)).toEqual([['My father', 'in a tin'], [Q.slice(0, 9), small.quote]]);
  });
  test('one that was dismissed is not carried to the half, and does not make an act to undo', () => {
    const a = before().dismiss(all.find((x) => x.quote === 'in a tin')?.id ?? '');
    expect(panel(half(a, B, split, [small]), split)).toEqual([['He wrote ', small.quote]]);
  });
  test('the half gets them with its own words, and after an undo nothing stands twice', () => {
    const a = half(before(), B, split, [small]);
    expect(groupsFor(coachingsShown(a.store, 'a.md'), split)[0]?.asides.map((x) => x.note.paragraph)).toEqual([A]);
    expect(panel(a.undo('a.md', split), split).flatMap((g) => g.slice(1)).sort()).toEqual(['in a tin', small.quote].sort());
  });
  test('the same paragraph read again: the older ones go as part of their reading, so any version brings them back with it', () => {
    const a = before().coach('2', { notes: [], asides: [] });
    expect(Object.keys(a.store.gone).filter((k) => k.startsWith('a:'))).toEqual([]);
  });
  test('a reading by 0.7.0 does not say what else there is, so what was known of its half stays', () => {
    const a = before().act((s) => putCoaching(s, 'a.md', split, { id: '2', paragraph: A, sayback: 's', job: '', at: ++time, notes: [] }, time));
    expect(panel(a, split)).toEqual([['My father'], ['My father', 'in a tin', small.quote]]);
  });
  test('two parts that the older reading is not at are read in one run: one undo brings both back', () => {
    const [first, last] = ['My father kept the seeds in a tin.', small.quote];
    const doc = `${first}\n\nHe wrote the names on old gas bills.\n\n${last}\n`;
    const a = before();
    for (const paragraph of [first, last]) a.act((s) => putCoaching(s, 'a.md', doc, { id: paragraph, paragraph, sayback: 's', job: '', at: ++time, notes: [], asides: [] }, time, 7));
    expect(panel(a, doc).flatMap((g) => g.slice(1))).toEqual([]);
    expect(panel(a.undo('a.md', doc), doc).flatMap((g) => g.slice(1)).sort()).toEqual(['in a tin', small.quote].sort());
    expect(lastRemoval(a.store, 'a.md')).toBeNull();
  });
  test('two computers read the same paragraph: what an undo brings back joins the reading that stands, less what was cleared', () => {
    const [LID1, TIN1] = [asidesOf([small], P).asides, asidesOf([tin], P).asides];
    const a = new PC('aaaaaa').coach('1', { notes: [], asides: [...LID1, ...TIN1, BILLS] }).act((s) => clearDone(s, 'a.md', DOC.replace(small.quote, 'So.'), ++time)).coach('2', { notes: [], asides: [] });
    a.take(new PC('bbbbbb').coach('3', { notes: [], asides: [BILLS] })).undo();
    expect(panel(a, DOC)).toEqual([['My father', 'in a tin', 'old gas bills']]);
  });
  test('one went to its half; then an older dismissed note comes back into the same reading: it does not bring a second one', () => {
    const a = new PC('aaaaaa').coach('1', { notes: [{ ...NOTE, id: 'n1', quote: 'the names' }], asides: all }).act((s) => dismiss(s, 'a.md', 'n1', split, ++time));
    half(a, B, split, [small]).undo('a.md', split).undo('a.md', split);
    expect(notesFor(a.store, 'a.md').map((n) => n.id)).toEqual(['n1']);
    expect(panel(a, split).flatMap((g) => g.slice(1)).sort()).toEqual(['in a tin', small.quote].sort());
  });
  test('all in one run is one act', () => {
    const a = before().act((s) => putCoaching(s, 'a.md', split, { id: '2', paragraph: A, sayback: 's', job: '', at: ++time, notes: [], asides: [] }, time, 7));
    a.act((s) => putCoaching(s, 'a.md', split, { id: '3', paragraph: B, sayback: 's', job: '', at: ++time, notes: [], asides: [] }, time, 7));
    expect(panel(a, split)).toEqual([['My father'], ['He wrote ']]);
    expect(panel(a.undo('a.md', split), split)).toEqual([['My father', 'in a tin', small.quote]]);
    expect(lastRemoval(a.store, 'a.md')).toBeNull();
  });
});

describe('after 30 days', () => {
  const DAY = 86_400_000;
  const text = (a: PC) => JSON.stringify([a.store]).includes(small.claim);
  const wait = (a: PC, days: number) => {
    a.store = loadStore(JSON.parse(JSON.stringify(a.store)), time + days * DAY);
    return a;
  };
  test('the words of a dismissed one leave the store; it stays away, also when a file that still has it comes', () => {
    for (const notes of [[], [{ ...NOTE, id: 'n1' }]]) {
      const a = new PC('aaaaaa').coach('1', { notes });
      const old = new PC('bbbbbb').take(a);
      a.dismiss(LID.id);
      const known = new PC('cccccc').take(a);
      expect(text(wait(a, 29))).toBe(true);
      expect([text(wait(a, 31)), a.seen()]).toEqual([false, [['old gas bills']]]);
      for (const file of [known, old]) expect([text(a.take(file)), a.seen()]).toEqual([false, [['old gas bills']]]);
      expect(known.take(a).store).toEqual(a.store);
      expect(lastRemoval(a.store, 'a.md')).toBeNull();
    }
  });
  test('two computers that each took another one out agree', () => {
    const a = new PC('aaaaaa').coach('1');
    const b = new PC('bbbbbb').take(a).dismiss(BILLS.id);
    wait(a.dismiss(LID.id), 31);
    wait(b, 31);
    const [x, y] = [wait(new PC('cccccc').take(a).take(b), 31), wait(new PC('dddddd').take(b).take(a), 31)];
    expect(x.store).toEqual(y.store);
    expect(x.seen()).toEqual([[]]);
  });
  test('all gone: it does not say that the paragraph reads well', () => {
    const a = new PC('aaaaaa').coach('1', { notes: [] }).dismiss(LID.id).dismiss(BILLS.id);
    expect(groupsFor(coachingsShown(wait(a, 31).store, 'a.md'), DOC).map(groupStatus)).toEqual(['No notes left.']);
  });
  test('said again, it is not stored again', () => {
    const a = wait(new PC('aaaaaa').coach('1').dismiss(LID.id), 31);
    a.act((s) => putCoaching(s, 'a.md', DOC, { id: '2', paragraph: P, sayback: 's', job: '', at: ++time, notes: [], asides: two }, time + 31 * DAY));
    expect([text(a), a.seen()]).toEqual([false, [['old gas bills']]]);
  });
  test('also out of a reading that waits for its file or for an undo', () => {
    const a = new PC('aaaaaa').coach('1').dismiss(LID.id);
    const b = new PC('bbbbbb').take(a);
    time += 20 * DAY;
    a.act((s) => removePath(s, 'a.md', ++time));
    b.coach('2', { asides: [] });
    expect([text(a), text(b)]).toEqual([true, true]);
    const olds = [[a, new PC('cccccc').take(a)], [b, new PC('cccccc').take(b)]] as const;
    expect([text(wait(a, 15)), text(wait(b, 15))]).toEqual([false, false]);
    expect([Object.keys(a.store.deleted), b.store.removals.length]).toEqual([['a.md'], 1]);
    // A file that still has them says the same act with the same date.
    for (const [x, old] of olds) expect([text(x.take(old)), text(new PC('cccccc').take(old).take(x))]).toEqual([false, false]);
  });
});

describe('the text changed', () => {
  const edited = DOC.replace('The lid was from another tin.', 'It had no lid.');
  test('its words are gone: done, and Clear done takes it and can bring it back', () => {
    const a = new PC('aaaaaa').coach('1');
    const [g] = groupsFor(coachingsShown(a.store, 'a.md'), edited);
    expect(g?.asides.map((x) => [x.note.quote, x.state])).toEqual([['old gas bills', 'open'], [small.quote, 'rewritten']]);
    expect(describeDone(donePart(coachingsShown(a.store, 'a.md'), edited))).toBe('1 done note');
    a.act((s) => clearDone(s, 'a.md', edited, ++time));
    expect([a.seen(), notesFor(a.store, 'a.md').length]).toEqual([[['old gas bills']], 1]);
    const last = lastRemoval(a.store, 'a.md');
    expect(last && describeRemoval(last)).toBe(`Cleared 1 done note: “${small.quote}”`);
    expect(a.undo('a.md', edited).seen()).toEqual(BOTH);
  });
  test('cleared because its words were gone, it comes again if the old words come back and a reader stumbles again; dismissed, it does not', () => {
    const cleared = new PC('aaaaaa').coach('1').act((s) => clearDone(s, 'a.md', edited, ++time));
    expect(cleared.coach('2').seen()).toEqual(BOTH);
    const crossed = new PC('aaaaaa').coach('1').act((s) => dismiss(s, 'a.md', LID.id, edited, ++time));
    expect([crossed.seen(), crossed.coach('2').seen()]).toEqual([[['old gas bills']], BOTH]);
    expect(new PC('aaaaaa').coach('1').dismiss(LID.id).coach('2').seen()).toEqual([['old gas bills']]);
  });
  test('Clear done takes a note and a smaller thing together, and one undo brings both', () => {
    const doc = edited.replace('the seeds in a tin', 'beans');
    const a = new PC('aaaaaa').coach('1').act((s) => clearDone(s, 'a.md', doc, ++time));
    expect([a.seen(), notesFor(a.store, 'a.md').length]).toEqual([[['old gas bills']], 0]);
    const last = lastRemoval(a.store, 'a.md');
    expect(last && [describeRemoval(last), describeReturn(last)]).toEqual(['Cleared 2 done notes: “the seeds in a tin” and 1 more', '2 cleared notes']);
    a.undo('a.md', doc);
    expect([a.seen(), notesFor(a.store, 'a.md').length]).toEqual([BOTH, 1]);
  });
  test('Clear done does not take a reading with something that still stands, but one with only dismissed things', () => {
    const doc = edited.replace('the seeds in a tin', 'beans');
    const a = new PC('aaaaaa').coach('1', { notes: [] });
    a.act((s) => clearDone(s, 'a.md', doc, ++time));
    expect(a.seen()).toEqual([['old gas bills']]);
    a.dismiss(BILLS.id).act((s) => clearDone(s, 'a.md', doc, ++time));
    expect(a.seen()).toEqual([]);
    expect(a.undo('a.md', doc).undo('a.md', doc).seen()).toEqual([['old gas bills']]);
  });
  test('a reading that Clear done takes as a whole keeps what it has: also a version that knows no Asides can bring it back whole', () => {
    const gone = `${Q}\n`;
    const a = new PC('aaaaaa').coach('1', { notes: [] }).act((s) => clearDone(s, 'a.md', gone, ++time));
    expect([a.seen(), Object.keys(a.store.gone).filter((k) => k.startsWith('a:'))]).toEqual([[], []]);
    const last = lastRemoval(a.store, 'a.md');
    expect(last && describeRemoval(last)).toBe('Cleared 1 old summary');
    expect(a.undo('a.md', gone).seen()).toEqual(BOTH);
  });
  test('with nothing done, Clear done changes nothing', () => {
    const a = new PC('aaaaaa').coach('1');
    expect(clearDone(a.store, 'a.md', DOC, 5)).toBe(a.store);
  });
});

describe('beside the notes', () => {
  const got0 = (raw: unknown) => {
    const { asides, unshown } = readStore(raw).store.byPath['a.md']?.[0] ?? {};
    return { asides, ...(unshown === undefined ? {} : { unshown }) };
  };
  test('the editor marks and counts notes only', () => {
    const a = new PC('aaaaaa').coach('1');
    const { marks, badges } = marksFor(coachingsShown(a.store, 'a.md'), DOC, null);
    expect([marks.map((m) => m.id), badges.map((b) => b.count)]).toEqual([['n1'], [1]]);
  });
  test('a damaged one goes, the others and the reading stay, and the damage is told', () => {
    const a = new PC('aaaaaa').coach('1');
    const raw = JSON.parse(JSON.stringify(a.store)) as { byPath: Record<string, { asides: unknown[] }[]> };
    raw.byPath['a.md']?.[0]?.asides.push({ id: 5 }, null);
    expect(got0(raw)).toEqual({ asides: two, unshown: 2 });
    const none = { ...raw, byPath: { 'a.md': [{ ...raw.byPath['a.md']?.[0], notes: [], asides: [{ id: 5 }] }] } };
    expect(groupsFor(readStore(none).store.byPath['a.md'] ?? [], DOC).map(groupStatus)).toEqual(['No main notes.']);
    for (const [asides, unshown] of [['x', 1], [[], 1], [[], undefined]] as const) expect(got0({ ...raw, byPath: { 'a.md': [{ ...raw.byPath['a.md']?.[0], asides, ...(asides === 'x' ? {} : { unshown: unshown && 'many' }) }] } })).toEqual({ asides: [], ...(unshown ? { unshown } : {}) });
    const removals = [{ path: 'a.md', at: 1, how: 'dismissed', coachings: [], logged: [], asides: [{ name: 5 }] }];
    expect(readStore({ ...raw, removals })).toMatchObject({ damaged: true, store: { removals: [] } });
    const got = readStore(raw);
    expect([got.damaged, got.store.byPath['a.md']?.[0]?.asides]).toEqual([true, two]);
  });
});
