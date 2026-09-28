import { describe, expect, test } from 'bun:test';
import { anchor, clearDone, coachingsFor, dismiss, emptyStore, isFresh, loadStore, noteState, notesFor, putCoaching, removePath, renamePath } from '../src/store';
import type { Coaching, StoredNote } from '../src/store';

const P1 = 'I walked to the harbour before dawn. It was a very important moment for me.';
const P2 = 'The gulls followed the boats out.';
const DOC = `${P1}\n\n${P2}`;
const note = (quote: string, paragraph = P1): StoredNote => ({
  id: quote, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level: 'idea', offered: [], at: 0,
});
const coaching = (paragraph: string, notes: StoredNote[], sayback = 'It says a thing.'): Coaching => ({ paragraph, sayback, job: '', at: 0, notes });

describe('anchor', () => {
  test('finds the quote inside its paragraph', () => {
    const at = anchor(note('a very important moment'), DOC);
    expect(at && DOC.slice(at.from, at.to)).toBe('a very important moment');
  });
  test('finds it when the paragraph was edited elsewhere, if the quote occurs once', () => {
    const edited = DOC.replace('before dawn', 'at first light');
    const at = anchor(note('a very important moment'), edited);
    expect(at && edited.slice(at.from, at.to)).toBe('a very important moment');
  });
  test('prefers the occurrence inside the original paragraph when the quote repeats', () => {
    const doc = `The boats. ${P2}\n\n${P1}\n\nThe boats.`;
    const at = anchor(note('The gulls', P2), doc);
    expect(at?.from).toBe(doc.indexOf(P2));
  });
  test('is null when the quote is gone', () => {
    expect(anchor(note('a very important moment'), DOC.replace('very important', 'quiet'))).toBeNull();
  });
});

describe('a Coaching', () => {
  test('keeps its Sayback, even with no notes', () => {
    const s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P2, [], 'Gulls follow boats.'), 1);
    expect(coachingsFor(s, 'a.md').map((c) => c.sayback)).toEqual(['Gulls follow boats.']);
    expect(notesFor(s, 'a.md')).toEqual([]);
  });
  test('coaching a paragraph again replaces its Coaching and keeps the others', () => {
    let s = emptyStore();
    s = putCoaching(s, 'a.md', DOC, coaching(P1, [note('a very important moment')]), 1);
    s = putCoaching(s, 'a.md', DOC, coaching(P2, [note('The gulls', P2)]), 1);
    s = putCoaching(s, 'a.md', DOC, coaching(P1, [note('before dawn')]), 1);
    expect(notesFor(s, 'a.md').map((n) => n.quote).sort()).toEqual(['The gulls', 'before dawn']);
    expect(coachingsFor(s, 'a.md')).toHaveLength(2);
  });
  test('coaching an edited paragraph replaces the Coaching of its earlier text', () => {
    const edited = P1.replace('before dawn', 'at first light');
    const doc = DOC.replace(P1, edited);
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('a very important moment')]), 1);
    s = putCoaching(s, 'a.md', doc, coaching(edited, []), 2);
    expect(coachingsFor(s, 'a.md').map((c) => c.paragraph)).toEqual([edited]);
  });
});

describe('freshness', () => {
  test('a paragraph whose text was coached is fresh; an edit makes it stale', () => {
    const s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, []), 1);
    expect(isFresh(s, 'a.md', P1)).toBe(true);
    expect(isFresh(s, 'a.md', P1.replace('dawn', 'noon'))).toBe(false);
    expect(isFresh(s, 'b.md', P1)).toBe(false);
  });
});

describe('note state', () => {
  test('open while the Quote is there, rewritten when it went and the paragraph stayed, gone with the paragraph', () => {
    const n = note('a very important moment');
    expect(noteState(n, DOC)).toBe('open');
    expect(noteState(n, DOC.replace('a very important moment for me', 'the tide turning under me'))).toBe('rewritten');
    expect(noteState(n, P2)).toBe('gone');
  });
});

describe('Outcomes', () => {
  const rewritten = DOC.replace('It was a very important moment for me.', 'The tide turned under the hull and nobody spoke.');
  test('dismiss removes one note and logs it dismissed', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn'), note('a very important moment')]), 1);
    s = dismiss(s, 'a.md', 'before dawn', DOC, 5);
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['a very important moment']);
    expect(s.outcomes).toEqual([{ at: 5, source: 'own', family: 'presence', level: 'idea', outcome: 'dismissed', delta: 0 }]);
  });
  test('clearing done notes logs each rewritten with its word delta, and keeps open ones', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn'), note('a very important moment')]), 1);
    s = clearDone(s, 'a.md', rewritten, 5);
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['before dawn']);
    expect(s.outcomes).toEqual([{ at: 5, source: 'own', family: 'presence', level: 'idea', outcome: 'rewritten', delta: 1 }]);
  });
  test('a coaching again logs the old notes: rewritten if their Quote went, left if it stayed', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn'), note('a very important moment')]), 1);
    const now = rewritten.split('\n\n')[0] ?? '';
    s = putCoaching(s, 'a.md', rewritten, coaching(now, []), 5);
    expect(s.outcomes.map((o) => o.outcome).sort()).toEqual(['left', 'rewritten']);
  });
  test('clearing drops a quiet Coaching whose paragraph is gone', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P2, []), 1);
    s = clearDone(s, 'a.md', P1, 5);
    expect(coachingsFor(s, 'a.md')).toEqual([]);
  });
});

describe('paths', () => {
  test('rename moves the Coachings; delete drops them', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn')]), 1);
    s = renamePath(s, 'a.md', 'b.md');
    expect(notesFor(s, 'a.md')).toEqual([]);
    expect(notesFor(s, 'b.md')).toHaveLength(1);
    s = removePath(s, 'b.md');
    expect(s.byPath).toEqual({});
  });
});

describe('loading saved data', () => {
  test('0.1.0 notes, a flat list per path, become one Coaching per paragraph with no Sayback', () => {
    const s = loadStore({ byPath: { 'a.md': [note('before dawn'), note('a very important moment'), note('The gulls', P2)] } });
    expect(coachingsFor(s, 'a.md').map((c) => [c.paragraph, c.notes.length, c.sayback])).toEqual([[P1, 2, ''], [P2, 1, '']]);
    expect(s.outcomes).toEqual([]);
  });
  test('anything unreadable is an empty store', () => {
    expect(loadStore(undefined)).toEqual(emptyStore());
    expect(loadStore({ byPath: 3 })).toEqual(emptyStore());
  });
});
