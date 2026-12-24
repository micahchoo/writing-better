import { describe, expect, test } from 'bun:test';
import { anchor } from '../src/locate';
import { clearDone, coachingsFor, dismiss, emptyStore, isFresh, loadStore, adoptMoved, describeRemoval, describeReturn, donePart, lastRemoval, lastUndone, noteState, notesFor, putCoaching, readStore, redoReplacement, removePath, renamePath, restorePath, undoRemoval } from '../src/store';
import type { Coaching, NoteStore, Removal, StoredNote } from '../src/store';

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
    expect(s.outcomes).toEqual([{ note: 'before dawn', at: 5, source: 'own', family: 'presence', level: 'idea', outcome: 'dismissed', delta: 0 }]);
  });
  test('clearing done notes logs each rewritten with its word delta, and keeps open ones', () => {
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn'), note('a very important moment')]), 1);
    s = clearDone(s, 'a.md', rewritten, 5);
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['before dawn']);
    expect(s.outcomes).toEqual([{ note: 'a very important moment', at: 5, source: 'own', family: 'presence', level: 'idea', outcome: 'rewritten', delta: 1 }]);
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
    s = removePath(s, 'b.md', 2);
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

describe('undo', () => {
  const rewritten = DOC.replace('a very important moment for me', 'the tide turning under me');
  const seeded = () => putCoaching(putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn'), note('a very important moment')]), 1), 'a.md', DOC, coaching(P2, [], 'Gulls.'), 1);
  const seen = (s: NoteStore, path = 'a.md') => coachingsFor(s, path).map((c) => [c.paragraph, c.sayback, c.notes.map((n) => n.id).sort()]).sort();
  const say = (s: NoteStore, path = 'a.md') => {
    const r = lastRemoval(s, path);
    return r ? describeRemoval(r) : null;
  };

  test('a dismissed note comes back, and its Outcome is withdrawn', () => {
    const before = seeded();
    const s = undoRemoval(dismiss(before, 'a.md', 'before dawn', DOC, 5), 'a.md', DOC);
    expect(seen(s)).toEqual(seen(before));
    expect(s.outcomes).toEqual([]);
    expect(lastRemoval(s, 'a.md')).toBeNull();
  });
  test('cleared notes come back together, with the summary that went with them', () => {
    const before = seeded();
    const cleared = clearDone(before, 'a.md', 'An unrelated line.', 5);
    expect(coachingsFor(cleared, 'a.md')).toEqual([]);
    const s = undoRemoval(cleared, 'a.md', 'An unrelated line.');
    expect(seen(s)).toEqual(seen(before));
    expect(s.outcomes).toEqual([]);
  });
  test('removals are undone newest first, each note path on its own', () => {
    let s = putCoaching(seeded(), 'b.md', DOC, coaching(P1, [note('I walked')]), 1);
    s = dismiss(s, 'a.md', 'before dawn', DOC, 5);
    s = clearDone(s, 'a.md', rewritten, 6);
    s = dismiss(s, 'b.md', 'I walked', DOC, 7);
    expect(say(s)).toBe('Cleared 1 done note: “a very important moment”');
    s = undoRemoval(s, 'a.md', rewritten);
    expect(say(s)).toBe('Dismissed “before dawn”');
    s = undoRemoval(s, 'a.md', rewritten);
    expect(seen(s)).toEqual(seen(seeded()));
    expect(notesFor(s, 'b.md')).toEqual([]);
    expect(say(s, 'b.md')).toBe('Dismissed “I walked”');
  });
  test('it outlives a restart and follows a rename', () => {
    const s = renamePath(dismiss(seeded(), 'a.md', 'before dawn', DOC, 5), 'a.md', 'b.md');
    const loaded = loadStore(JSON.parse(JSON.stringify(s)), 6);
    expect(seen(undoRemoval(loaded, 'b.md', DOC), 'b.md')).toEqual(seen(seeded()));
  });
  test('coaching again can be undone: the older notes and summary return, the newer ones wait to be taken back', () => {
    const before = dismiss(seeded(), 'a.md', 'before dawn', DOC, 5);
    const newer = { ...coaching(P1, [note('a very important moment')], 'Newer.'), at: 6 };
    newer.notes = newer.notes.map((n) => ({ ...n, id: 'new' }));
    const after = putCoaching(before, 'a.md', DOC, newer, 6);
    expect(say(after)).toBe('The new coaching replaced 1 older note');
    let s = undoRemoval(after, 'a.md', DOC, 7);
    expect(seen(s)).toEqual(seen(before));
    expect(s.outcomes).toEqual(before.outcomes);
    // The next undo goes further back, and no Quote is there twice.
    const further = undoRemoval(s, 'a.md', DOC, 8);
    expect(seen(further)).toEqual(seen(seeded()));
    expect(describeReturn(lastUndone(s, 'a.md') as Removal)).toBe('1 newer note');
    s = redoReplacement(s, 'a.md', DOC, 9);
    expect(seen(s)).toEqual(seen(after));
    expect(lastUndone(s, 'a.md')).toBeNull();
    expect(seen(undoRemoval(s, 'a.md', DOC, 10))).toEqual(seen(before));
  });
  test('all that one run replaces is one step', () => {
    let s = putCoaching(seeded(), 'a.md', DOC, { ...coaching(P1, [], 'N1'), at: 6 }, 6, 100);
    s = putCoaching(s, 'a.md', DOC, { ...coaching(P2, [note('The gulls', P2)], 'N2'), at: 7 }, 7, 100);
    expect(s.removals).toHaveLength(1);
    expect(seen(undoRemoval(s, 'a.md', DOC, 8))).toEqual(seen(seeded()));
  });
  test('coaching a paragraph for the first time is not a removal', () => {
    expect(seeded().removals).toEqual([]);
  });
  test('clearing when nothing is done changes nothing', () => {
    const s = seeded();
    expect(clearDone(s, 'a.md', DOC, 5)).toBe(s);
    expect(donePart(coachingsFor(s, 'a.md'), DOC)).toEqual([]);
  });
  test('what was removed is described by its words', () => {
    let s = clearDone(seeded(), 'a.md', P2, 5);
    expect(say(s)).toBe('Cleared 2 done notes: “before dawn” and 1 more');
    s = clearDone(putCoaching(emptyStore(), 'a.md', DOC, coaching(P2, []), 1), 'a.md', P1, 5);
    expect(say(s)).toBe('Cleared 1 old summary');
    s = dismiss(putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note(P1)]), 1), 'a.md', P1, DOC, 5);
    expect(say(s)).toBe('Dismissed “I walked to the harbour before dawn. It…”');
  });
  test('and named again in the menu that brings it back', () => {
    const name = (s: NoteStore) => {
      const r = lastRemoval(s, 'a.md');
      return r && describeReturn(r);
    };
    expect(name(dismiss(seeded(), 'a.md', 'before dawn', DOC, 5))).toBe('“before dawn”');
    expect(name(clearDone(seeded(), 'a.md', P2, 5))).toBe('2 cleared notes');
  });
  test('an undo leaves a note where it stands in another file, and brings the rest', () => {
    const cleared = clearDone(seeded(), 'a.md', P2, 5);
    const [first, second] = cleared.removals[0]!.coachings.flatMap((c) => c.notes);
    const s = { ...cleared, byPath: { ...cleared.byPath, 'b.md': [coaching(P1, [first!])] } };
    expect(notesFor(undoRemoval(s, 'a.md', P2, 6), 'a.md').map((n) => n.id)).toEqual([second!.id]);
  });
  test('it keeps a bounded history: 50 removals, 30 days', () => {
    const many = Array.from({ length: 60 }, (_, i) => note(`n${i}`));
    let s = putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, many), 1);
    for (const n of many) s = dismiss(s, 'a.md', n.id, DOC, 5);
    expect(s.removals).toHaveLength(50);
    expect(loadStore(s, 5 + 31 * 86_400_000).removals).toEqual([]);
  });
});

describe('a paragraph split after it was coached', () => {
  const S = ['One day the old harbour was quiet.', 'The men stood around the boats for hours.', 'My uncle spoke about nets and the price of diesel.', 'He was very sure of himself.'];
  const whole = S.join(' ');
  const first = S.slice(0, 3).join(' ');
  const last = S[3] as string;
  const doc = `${first}\n\n${last}`;
  const start = putCoaching(emptyStore(), 'a.md', whole, coaching(whole, [note('harbour was quiet', whole), note('stood around', whole), note('very sure', whole)]), 1);
  const coachedFirst = putCoaching(start, 'a.md', doc, { ...coaching(first, [note('One day', first)], 'New.'), at: 2 }, 2);
  test('an open note in the half that was not coached stays, at its half', () => {
    expect(coachingsFor(coachedFirst, 'a.md').map((c) => [c.paragraph, c.notes.map((n) => n.id)])).toEqual([[first, ['One day']], [last, ['very sure']]]);
    expect(isFresh(coachedFirst, 'a.md', last)).toBe(false);
  });
  test('the notes that were replaced come back, and no note is there twice', () => {
    const s = undoRemoval(coachedFirst, 'a.md', doc, 3);
    expect(notesFor(s, 'a.md').map((n) => n.id).sort()).toEqual(['harbour was quiet', 'stood around', 'very sure']);
  });
  test('coaching the other half then replaces the note that stayed', () => {
    const s = putCoaching(coachedFirst, 'a.md', doc, { ...coaching(last, [], 'Half.'), at: 3 }, 3);
    expect(coachingsFor(s, 'a.md').map((c) => [c.sayback, c.notes.length])).toEqual([['New.', 1], ['Half.', 0]]);
    expect(notesFor(undoRemoval(s, 'a.md', doc, 4), 'a.md').map((n) => n.id).sort()).toEqual(['One day', 'very sure']);
  });
  test('either half first: a note is replaced by the coaching of its own half', () => {
    const s = putCoaching(start, 'a.md', doc, { ...coaching(last, [], 'Half.'), at: 2 }, 2);
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['harbour was quiet', 'stood around']);
  });
});

test('a Quote that also stands elsewhere is not done when another word of its paragraph changed', () => {
  const other = 'It was very very cold in the church too, and the priest spoke for a long time.';
  const was = 'The harbour was quiet that morning and very very cold for the men who worked there.';
  const doc = `${other}\n\n${was.replace('morning', 'evening')}`;
  const n = note('very very cold', was);
  expect(anchor(n, doc)?.from).toBe(doc.lastIndexOf('very very cold'));
  const s = putCoaching(emptyStore(), 'a.md', was, coaching(was, [n]), 1);
  expect(clearDone(s, 'a.md', doc, 2)).toBe(s);
  // Its own words went; the same words in two other paragraphs are not its Quote.
  expect(noteState(n, `${other}\n\n${doc.replace('evening and very very cold', 'evening and icy')}`)).toBe('rewritten');
});

describe('a deleted file', () => {
  const seeded = () => putCoaching(putCoaching(emptyStore(), 'a.md', DOC, coaching(P1, [note('before dawn')]), 1), 'a.md', DOC, coaching(P2, []), 1);
  test('gives its notes back when it returns, also after a restart', () => {
    const gone = removePath(seeded(), 'a.md', 5);
    expect(coachingsFor(gone, 'a.md')).toEqual([]);
    const back = restorePath(loadStore(JSON.parse(JSON.stringify(gone)), 6), 'a.md', DOC);
    expect(coachingsFor(back, 'a.md')).toEqual(coachingsFor(seeded(), 'a.md'));
    expect(back.deleted).toEqual({});
  });
  test('a new, unrelated file at that path shows none of them, and they wait', () => {
    const gone = removePath(seeded(), 'a.md', 5);
    expect(restorePath(gone, 'a.md', '')).toBe(gone);
    expect(restorePath(gone, 'a.md', 'A shopping list for Thursday.')).toBe(gone);
    expect(notesFor(restorePath(gone, 'a.md', DOC), 'a.md')).toHaveLength(1);
  });
  test('deleted twice: neither set of notes is lost', () => {
    let s = removePath(seeded(), 'a.md', 5);
    const other = 'A shopping list for Thursday, with salt and string.';
    s = removePath(putCoaching(s, 'a.md', other, coaching(other, [note('salt and string', other)]), 6), 'a.md', 7);
    expect(notesFor(restorePath(s, 'a.md', other), 'a.md').map((n) => n.id)).toEqual(['salt and string']);
    expect(notesFor(restorePath(s, 'a.md', DOC), 'a.md').map((n) => n.id)).toEqual(['before dawn']);
  });
  test('moved outside Obsidian: the new place gets the notes, the old one keeps its own', () => {
    const gone = removePath(seeded(), 'a.md', 5);
    const s = adoptMoved(gone, 'a.md', 'b.md', DOC);
    expect(coachingsFor(s, 'b.md')).toEqual(coachingsFor(seeded(), 'a.md'));
    // The copy has names of its own, so that two computers never have one note in two places.
    expect(notesFor(s, 'b.md').some((n) => s.deleted['a.md']?.coachings.some((c) => c.notes.some((m) => m.id === n.id)))).toBe(false);
    expect(coachingsFor(restorePath(s, 'a.md', DOC), 'a.md').map((c) => [c.paragraph, c.sayback, c.notes.map((n) => n.quote)])).toEqual(coachingsFor(seeded(), 'a.md').map((c) => [c.paragraph, c.sayback, c.notes.map((n) => n.quote)]));
    expect(adoptMoved(gone, 'a.md', 'b.md', 'A shopping list for Thursday.')).toBe(gone);
  });
  test('moved outside Obsidian and then renamed back: each note is there once', () => {
    const moved = adoptMoved(removePath(seeded(), 'a.md', 5), 'a.md', 'a copy.md', DOC);
    const back = restorePath(renamePath(moved, 'a copy.md', 'a.md'), 'a.md', DOC);
    expect(coachingsFor(back, 'a.md')).toEqual(coachingsFor(seeded(), 'a.md'));
    expect(back.deleted).toEqual({});
    // Dismissed at the other place, a note does not come back as its own copy.
    const less = dismiss(moved, 'a copy.md', 'before dawn', DOC, 6);
    expect(notesFor(restorePath(renamePath(less, 'a copy.md', 'a.md'), 'a.md', DOC), 'a.md')).toEqual([]);
  });
  test('notes of a deleted file are kept for 30 days', () => {
    const gone = removePath(seeded(), 'a.md', 5);
    expect(loadStore(gone, 5 + 29 * 86_400_000).deleted).toHaveProperty(['a.md']);
    expect(loadStore(gone, 5 + 31 * 86_400_000).deleted).toEqual({});
  });
});

test('data saved by 0.2.0 loads, and damaged history is dropped without the notes', () => {
  const byPath = { 'a.md': [coaching(P1, [note('before dawn')])] };
  expect(loadStore({ byPath, outcomes: [] })).toEqual({ byPath, outcomes: [], removals: [], deleted: {}, gone: {}, moved: [] });
  expect(loadStore({ byPath, outcomes: [], removals: [null, { path: 3 }, 'x'], deleted: { 'b.md': 4 } })).toEqual({ byPath, outcomes: [], removals: [], deleted: {}, gone: {}, moved: [] });
});

test('a damaged Outcome does not stop the load of the notes', () => {
  const whole = { byPath: { 'a.md': [{ paragraph: 'p', sayback: '', job: '', at: 1, notes: [{ id: '1', paragraph: 'p', quote: 'p', at: 1 }] }] }, objections: [{ note: '1', words: 'w', verdict: 'withdrawn', writer: 'right', quote: 'p', reason: 'r', by: 'm', about: 'x', at: 1 }] };
  for (const note of [5, null, {}, [], true]) {
    const lost = { note, at: Date.now(), outcome: 'rewritten', trace: { path: 'a.md', made: Date.now(), rows: 'x', quote: 'x' } };
    const removal = { at: Date.now(), path: 'a.md', how: 'dismissed', coachings: [], logged: [lost] };
    const store = loadStore({ ...whole, outcomes: [lost], removals: [removal] });
    expect([notesFor(store, 'a.md').length, store.outcomes, store.removals[0]?.logged, readStore({ ...whole, outcomes: [lost] }).damaged]).toEqual([1, [], [], true]);
  }
});

test('one damaged entry does not take the sound ones with it', () => {
  const good = coaching(P1, [note('before dawn')]);
  const list = [good, null, { ...good, paragraph: P2, notes: [null, note('The gulls', P2)] }];
  const now = Date.now();
  const s = loadStore({ byPath: { 'a.md': list }, removals: [{ path: 'a.md', at: now, how: 'dismissed', coachings: list, logged: [null] }], deleted: { 'b.md': { at: now, coachings: list } } });
  for (const cs of [s.byPath['a.md'], s.removals[0]?.coachings, s.deleted['b.md']?.coachings]) expect(cs?.map((c) => c.notes.length)).toEqual([1, 1]);
  expect(s.removals[0]?.logged).toEqual([]);
});

test('a rewritten Quote stays done when paragraphs much like its own hold the same words', () => {
  const like = (i: number, words = 'was quiet and very cold') => `Paragraph ${i} says the harbour number ${i} ${words} for the many men who worked there in winter ${i}.`;
  const doc = [like(0, 'froze'), like(1), like(2)].join('\n\n');
  expect(noteState(note('was quiet and very cold', like(0)), doc)).toBe('rewritten');
});
