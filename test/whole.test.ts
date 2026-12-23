// A reading of the whole piece after it was made: what the writer does to the text, and to the reading.
import { describe, expect, test } from 'bun:test';
import { groupsFor, marksFor, wholesFor } from '../src/marks';
import { hash, merge } from '../src/merge';
import { openingOf } from '../src/piece';
import { clearDone, coachingsFor, describeRemoval, describeReturn, dismissReading, emptyStore, isFresh, lastRemoval, lastUndone, loadStore, putCoaching, putReading, redoReplacement, removePath, renamePath, restorePath, undoRemoval } from '../src/store';
import type { Coaching, NoteStore } from '../src/store';

const P = ['The boat cost him everything he had saved in nine years.', 'My aunt kept bees behind the chapel and spoke to them.', 'He had put nine years of savings into that boat.', 'In the evening we ate bread and watched the tide go out.'];
const DOC = P.join('\n\n');
const reading = (id = 'w1', at = 5): Coaching => ({ id, paragraph: '', sayback: 'x', job: '', at, notes: [], piece: { words: 40, skipped: {}, mark: hash(DOC), parts: P.map((p) => ({ says: `${id} says`, opening: openingOf(p, { from: 0, to: p.length }), person: 'I', tense: 'past' })) } });
const single = (paragraph: string, quote: string): Coaching => ({ id: `c${quote}`, paragraph, sayback: 's', job: '', at: 6, notes: [{ id: quote, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'x', level: 'line', offered: [], at: 6 }] });
const start = () => putReading(emptyStore(), 'N.md', DOC, reading(), 5);
const both = () => putCoaching(start(), 'N.md', DOC, single(P[0] ?? '', 'saved'), 6);
const has = (s: NoteStore, path = 'N.md') => coachingsFor(s, path).map((c) => c.id).sort();

describe('a reading and the notes on paragraphs', () => {
  test('neither replaces the other', () => {
    expect(has(both())).toEqual(['csaved', 'w1']);
    expect(has(putReading(both(), 'N.md', DOC, reading('w2', 7), 7))).toEqual(['csaved', 'w2']);
  });
  test('the paragraphs that were read do not count as coached', () => {
    expect(P.some((p) => isFresh(start(), 'N.md', p))).toBe(false);
  });
  test('the panel shows it by itself, and the editor marks nothing for it', () => {
    const all = coachingsFor(both(), 'N.md');
    expect([groupsFor(all, DOC).length, wholesFor(all).length]).toEqual([1, 1]);
    expect(marksFor(all, DOC, null)).toMatchObject({ marks: [{ id: 'saved' }], badges: [{ from: 0, count: 1 }] });
    expect(marksFor(coachingsFor(start(), 'N.md'), DOC, null)).toEqual({ marks: [], badges: [] });
  });
  test('Clear done never takes it, whatever the writer changed', () => {
    expect(has(clearDone(both(), 'N.md', 'Quite another text.', 8))).toEqual(['w1']);
  });
});

describe('what is removed comes back', () => {
  test('a newer reading replaces the older one; undo and redo exchange them', () => {
    const s = putReading(start(), 'N.md', DOC, reading('w2', 7), 7);
    const last = lastRemoval(s, 'N.md');
    expect(last && [describeRemoval(last), describeReturn(last)]).toEqual(['The new reading replaced the older one', 'the older reading']);
    const back = undoRemoval(s, 'N.md', DOC, 99);
    expect(has(back)).toEqual(['w1']);
    const undone = lastUndone(back, 'N.md');
    expect(undone && describeReturn(undone)).toBe('the newer reading');
    expect(has(redoReplacement(back, 'N.md', DOC, 100))).toEqual(['w2']);
  });
  test('a reading that the writer removes, with all its lines', () => {
    const s = dismissReading(both(), 'N.md', 'w1', DOC, 9);
    const last = lastRemoval(s, 'N.md');
    expect([has(s), last && describeRemoval(last), last && describeReturn(last)]).toEqual([['csaved'], 'Removed the reading of the whole piece', 'the reading of the whole piece']);
    const back = undoRemoval(s, 'N.md', DOC, 99);
    expect(has(back)).toEqual(['csaved', 'w1']);
    expect(wholesFor(coachingsFor(back, 'N.md'))[0]?.piece.parts.map((p) => p.says)).toEqual(P.map(() => 'w1 says'));
  });
  test('the file is deleted and comes back: so does the reading; another file with that name does not get it', () => {
    const gone = removePath(start(), 'N.md', 8);
    expect(has(restorePath(gone, 'N.md', 'Quite another text.'))).toEqual([]);
    expect(has(restorePath(gone, 'N.md', DOC))).toEqual(['w1']);
  });
  test('a rename takes the reading along', () => {
    expect(has(renamePath(start(), 'N.md', 'M.md'), 'M.md')).toEqual(['w1']);
  });
});

test('two computers read the piece: both readings stay, saved and loaded, in any order', () => {
  const [a, b] = [start(), putReading(emptyStore(), 'N.md', DOC, reading('w2', 7), 7)].map((s) => loadStore(JSON.parse(JSON.stringify(s)), 10)) as [NoteStore, NoteStore];
  expect(merge(a, b)).toEqual(merge(b, a, b));
  expect(wholesFor(coachingsFor(merge(a, b), 'N.md')).map((w) => w.id)).toEqual(['w2', 'w1']);
  // One of them removes a reading: it is gone on both, and the other stays.
  expect(has(merge(b, dismissReading(merge(a, b), 'N.md', 'w1', DOC, 9)))).toEqual(['w2']);
});
