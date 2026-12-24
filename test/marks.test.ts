import { describe, expect, test } from 'bun:test';
import { coachingAt, groupStatus, groupsFor, marksFor, stepTo } from '../src/marks';
import type { Coaching, StoredNote } from '../src/store';

const P1 = 'I walked to the harbour before dawn. It was a very important moment for me.';
const P2 = 'The gulls followed the boats out.';
const DOC = `${P1}\n\n${P2}`;
const note = (quote: string, paragraph = P1, level: StoredNote['level'] = 'idea'): StoredNote => ({
  id: quote, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level, offered: [], at: 0,
});
const coaching = (paragraph: string, notes: StoredNote[]): Coaching => ({ paragraph, sayback: 's', job: '', at: 0, notes });

describe('marksFor', () => {
  const cs = [coaching(P1, [note('before dawn', P1, 'line'), note('a very important moment')]), coaching(P2, [])];
  test('one mark per open note, in document order, carrying its Level', () => {
    const { marks } = marksFor(cs, DOC, null);
    expect(marks.map((m) => [DOC.slice(m.from, m.to), m.level])).toEqual([['before dawn', 'line'], ['a very important moment', 'idea']]);
  });
  test('only the active note is marked active', () => {
    const { marks } = marksFor(cs, DOC, 'a very important moment');
    expect(marks.map((m) => m.active)).toEqual([false, true]);
  });
  test('a note whose Quote is gone gets no mark', () => {
    expect(marksFor(cs, DOC.replace('before dawn', 'at noon'), null).marks).toHaveLength(1);
  });
  test('each coached paragraph gets a badge at its start with its count of open notes', () => {
    expect(marksFor(cs, DOC, null).badges).toEqual([{ from: 0, count: 2 }, { from: DOC.indexOf(P2), count: 0 }]);
  });
  test('a paragraph that is gone gets no badge', () => {
    expect(marksFor(cs, P2, null).badges).toEqual([{ from: 0, count: 0 }]);
  });
});

describe('stepTo', () => {
  const marks = [{ from: 5, to: 9 }, { from: 20, to: 30 }, { from: 40, to: 45 }];
  test('forward goes to the next mark after the cursor, and wraps', () => {
    expect(stepTo(marks, 0, 1)).toEqual(marks[0]);
    expect(stepTo(marks, 5, 1)).toEqual(marks[1]);
    expect(stepTo(marks, 41, 1)).toEqual(marks[0]);
  });
  test('backward goes to the mark before the cursor, and wraps', () => {
    expect(stepTo(marks, 20, -1)).toEqual(marks[0]);
    expect(stepTo(marks, 3, -1)).toEqual(marks[2]);
  });
  test('nothing to step to is null', () => {
    expect(stepTo([], 3, 1)).toBeNull();
  });
});

describe('groupsFor', () => {
  test('groups follow the paragraphs\' order in the text; a vanished paragraph goes last', () => {
    const cs = [coaching(P2, []), coaching('A paragraph that is not there any more at all.', []), coaching(P1, [])];
    expect(groupsFor(cs, DOC).map((g) => g.coaching.paragraph)).toEqual([P1, P2, 'A paragraph that is not there any more at all.']);
  });
  test('open notes come first, idea before structure before line; done notes last', () => {
    const cs = [coaching(P1, [note('I walked', P1, 'line'), note('gone words'), note('before dawn', P1, 'structure'), note('a very important moment')])];
    const [g] = groupsFor(cs, DOC);
    expect(g?.notes.map((n) => [n.note.quote, n.state])).toEqual([
      ['a very important moment', 'open'], ['before dawn', 'open'], ['I walked', 'open'], ['gone words', 'rewritten'],
    ]);
  });
});

describe('groupStatus says what is true', () => {
  const status = (c: Coaching, doc = DOC) => groupsFor([c], doc).map(groupStatus)[0];
  test('open, rewritten, emptied by the writer, never had any, gone', () => {
    expect(status(coaching(P1, [note('before dawn'), note('gone words')]))).toBe('1 note');
    expect(status(coaching(P1, [note('gone words')]))).toBe('You rewrote the words of its note.');
    expect(status(coaching(P1, [note('gone words'), note('lost words')]))).toBe('You rewrote the words of all 2 notes.');
    expect(status({ ...coaching(P1, []), emptied: true })).toBe('No notes left.');
    expect(status({ ...coaching(P1, []), asides: [] })).toBe('Reads well. Nothing to note.');
    expect(status({ ...coaching(P1, []), asides: [], unshown: 1 })).toBe('No main notes.');
    // A reading by 0.7.0 or earlier: whether there was more, nobody knows.
    expect(status(coaching(P1, []))).toBe('No notes.');
    expect(status(coaching(P1, []), 'Unrelated.')).toBe('This paragraph is no longer in the note.');
  });
});

describe('coachingAt', () => {
  const cs = [coaching(P1, []), coaching(P2, [])];
  test('the Coaching whose paragraph holds the offset', () => {
    expect(coachingAt(cs, DOC, 3)?.paragraph).toBe(P1);
    expect(coachingAt(cs, DOC, DOC.length)?.paragraph).toBe(P2);
  });
  test('null between paragraphs or in one never coached', () => {
    expect(coachingAt(cs, DOC, P1.length + 1)).toBeNull();
    expect(coachingAt([cs[0] as Coaching], DOC, DOC.length)).toBeNull();
  });
});
