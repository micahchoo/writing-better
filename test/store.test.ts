import { describe, expect, test } from 'bun:test';
import { anchor, dismiss, emptyStore, notesFor, putParagraph, removePath, renamePath } from '../src/store';
import type { StoredNote } from '../src/store';

const P1 = 'I walked to the harbour before dawn. It was a very important moment for me.';
const P2 = 'The gulls followed the boats out.';
const DOC = `${P1}\n\n${P2}`;
const note = (quote: string, paragraph = P1): StoredNote => ({
  id: quote, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level: 'idea', offered: [], at: 0,
});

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
    const n = note('The gulls', P2);
    const at = anchor(n, doc);
    expect(at?.from).toBe(doc.indexOf(P2));
  });
  test('is null when the quote is gone', () => {
    expect(anchor(note('a very important moment'), DOC.replace('very important', 'quiet'))).toBeNull();
  });
});

describe('the store', () => {
  test('coaching a paragraph again replaces its notes and keeps the others', () => {
    let s = emptyStore();
    s = putParagraph(s, 'a.md', DOC, P1, [note('a very important moment')]);
    s = putParagraph(s, 'a.md', DOC, P2, [note('The gulls', P2)]);
    s = putParagraph(s, 'a.md', DOC, P1, [note('before dawn')]);
    expect(notesFor(s, 'a.md').map((n) => n.quote).sort()).toEqual(['The gulls', 'before dawn']);
  });
  test('an empty coaching clears the paragraph', () => {
    let s = putParagraph(emptyStore(), 'a.md', DOC, P1, [note('before dawn')]);
    s = putParagraph(s, 'a.md', DOC, P1, []);
    expect(notesFor(s, 'a.md')).toEqual([]);
  });
  test('dismiss removes one note by id', () => {
    let s = putParagraph(emptyStore(), 'a.md', DOC, P1, [note('before dawn'), note('a very important moment')]);
    s = dismiss(s, 'a.md', 'before dawn');
    expect(notesFor(s, 'a.md').map((n) => n.id)).toEqual(['a very important moment']);
  });
  test('rename moves the notes; delete drops them', () => {
    let s = putParagraph(emptyStore(), 'a.md', DOC, P1, [note('before dawn')]);
    s = renamePath(s, 'a.md', 'b.md');
    expect(notesFor(s, 'a.md')).toEqual([]);
    expect(notesFor(s, 'b.md')).toHaveLength(1);
    s = removePath(s, 'b.md');
    expect(s.byPath).toEqual({});
  });
});
