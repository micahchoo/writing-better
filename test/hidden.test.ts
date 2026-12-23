// What Obsidian hides, or shows as something else than prose, in its reading view or in its editor.
// Each note below was put into Obsidian 1.16 itself; `against-obsidian.mjs` in the ledger of 0.6.0 does it with thousands.
import { describe, expect, test } from 'bun:test';
import { HOLE, hiddenIn, withoutComments } from '../src/hidden';
import { paragraphs } from '../src/paragraphs';
import { countWords, pieceOf } from '../src/piece';
import { notCoached, notSent, unclearText } from '../src/unclear-text';
import { sentIn } from '../src/without-comments';
import { CLOSED, NO_PER_CENT, OPEN, PER_CENT } from './hidden-notes';

const left = (doc: string) => (hiddenIn(doc).shown.match(/\w+/g) ?? []).join(' ');

describe('hidden, whatever stands around it, and the prose after it is read', () => {
  for (const [doc, is] of [...CLOSED, ...PER_CENT, ...NO_PER_CENT]) test(JSON.stringify(doc.slice(0, 60)), () => expect(left(doc)).toBe(is));
});

describe('where a mark is left open, or the two views read it in two ways, nothing after it is read', () => {
  for (const doc of OPEN) {
    test(JSON.stringify(doc), () => {
      expect(left(doc)).toBe('a');
      const piece = pieceOf(doc);
      expect(piece.units.map((u) => u.text.replace(/ \((?:code|formula)\)/, ''))).toEqual(['a']);
      expect(piece.unclear.length).toBeGreaterThan(0);
      // What is not read is counted.
      expect(piece.skippedWords).toBe(countWords(doc) - 1);
    });
  }
  test('a footnote in the text of a link: the two views end it in two places', () => {
    expect(left('a [b ^[x] y](http://e.org) z')).toBe('a b');
  });
  test('each place is told with its line, its mark, and how far it goes', () => {
    const places = (doc: string) => pieceOf(doc).unclear.map((u) => [u.mark, ...u.lines, u.isToEnd]);
    expect(places('a\n\nb %%x%% c')).toEqual([]);
    expect(places('a\n\nb %%x\n\ny')).toEqual([['%%', 3, 5, true]]);
    expect(places('a\n\nit`s b\n\nc')).toEqual([['`', 3, 3, false]]);
    expect(places('a\n\nb <b> x\ny\n\nz')).toEqual([['<b>', 3, 6, true]]);
    expect(places('a\n\nb <3 x <!-- x --> y\n\nz')).toEqual([['<3', 3, 3, false]]);
    expect(places('a\n\n# b %%x\n\ny')).toEqual([['%%', 3, 5, true]]);
  });
});

test('signs that hide nothing in Obsidian hide nothing', () => {
  for (const doc of ['He was 100% sure, a < b, x <y and #tag, *so* it - is.', 'It cost $5 or $10.', '1) one\n2) two\n\n    - three', 'A line\n---\nand more', 'He said [so] and (that).']) expect(hiddenIn(doc).holes).toEqual([]);
});

/** Random notes in which the forms nest. A word with x in it is hidden by a whole form; one with y stands in the open. */
function notes(count: number, seen: (doc: string) => void) {
  let s = 4;
  const R = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const pick = <T>(a: T[]) => a[Math.floor(R() * a.length)] as T;
  let n = 0;
  const word = (k: 'x' | 'y') => Array.from({ length: 1 + Math.floor(R() * (R() < 0.1 ? 90 : 6)) }, () => `${k}${n++}`).join(' ') + pick(['', '.']);
  const x = () => word('x');
  const tick = '`';
  const fence = tick.repeat(3);
  const inline = () => pick([() => `%%${x()}%%`, () => `<!-- ${x()} -->`, () => tick + x() + tick, () => `$$${x()}$$`, () => `^[${x()}]`, () => `<b>${x()}</b>`, () => `![${x()}](x${n++}.png)`, () => `%%${x()} **${x()}** [${x()}](http://e.org)%%`])();
  const text = (): string => `${Array.from({ length: 1 + Math.floor(R() * 5) }, () => `${word('y')} ${R() < 0.6 ? inline() : ''}`).join(pick([' ', '\n']))} ${word('y')}`;
  const inside = (t: string, by: string) => t.split('\n').map((l) => (l ? by + l : l)).join('\n');
  const block = () => pick([text, text, text, () => `# ${text().replace(/\n/g, ' ')}`, () => `%%\n${x()}\n\n${x()}\n%%`, () => `${fence}js\n${x()}\n\n${x()}\n${fence}`, () => `> ${x()}\n> ${x()}`, () => `<details>\n${x()}\n\n${x()}\n</details>`, () => `$$\n${x()}\n$$`,
    () => `- ${inside(text(), '  ').trim()}\n- ${inside(text(), '  ').trim()}`, () => `- ${word('y')}\n\n  ${fence}\n  ${x()}\n  ${fence}`, () => `- > ${x()}`, () => `| ${x()} | ${x()} |\n|---|---|\n| ${x()} | ${x()} |`, () => `<pre>\n${x()}\n\n${x()}\n</pre>`])();
  for (let i = 0; i < count; i++) seen(Array.from({ length: 2 + Math.floor(R() * 14) }, block).join('\n\n'));
}

test('in 3,000 notes that mix the forms, no hidden word is in a part, each other word is in exactly one, and the numbers told are true', () => {
  notes(3000, (doc) => {
    const { units, words, skippedWords } = pieceOf(doc);
    const sent = units.flatMap((u) => [...u.before, u.text].join('\n').match(/\b[xy]\d+/g) ?? []);
    expect(sent.filter((w) => w.startsWith('x'))).toEqual([]);
    expect(sent).toEqual(doc.match(/\by\d+/g) ?? []);
    expect(words).toBe(units.reduce((sum, u) => sum + u.words, 0));
    expect(words + skippedWords).toBe(countWords(doc));
  });
}, 60_000);

test('each place in what is shown is the same place in the note', () => {
  notes(300, (doc) => {
    for (const text of [hiddenIn(doc).shown, withoutComments(doc)]) {
      expect(text.length).toBe(doc.length);
      for (let i = 0; i < doc.length; i++) if (text[i] !== HOLE && text[i] !== doc[i]) expect(text.charCodeAt(i)).toBeGreaterThan(0xFDCF);
    }
  });
});

describe('what is told of text that is left out', () => {
  const told = (doc: string) => unclearText(pieceOf(doc).unclear);
  test('nothing when all is clear', () => expect(told('a %%x%% b')).toBe(''));
  test('the line, the mark, how far it goes, and what to do', () => {
    expect(told('a\n\nb %%x\n\ny')).toBe('On line 3 it is not clear what “%%” hides, so nothing after it is read. Close the mark there, or take it out.');
    expect(told('a\n\nit`s b\n\nc')).toBe('On line 3 it is not clear what “`” hides, so the rest of that line is not read. Close the mark there, or take it out.');
  });
  test('many places: three by name', () => {
    expect(told('it`s b\n\n'.repeat(5))).toMatch(/^On line 1 .* On line 3 .* On line 5 .* So it is at 2 more places\. Close these marks there, or take them out\.$/);
  });
});

describe('a paragraph as coaching sends it', () => {
  const sent = (doc: string, n = 0) => {
    const p = paragraphs(doc)[n];
    if (!p) throw new Error('no such paragraph');
    return { ...sentIn(doc)(p), p };
  };
  test('has no comment in it, and keeps its code, its quotes and its links', () => {
    expect(sent('He `ran` home %%ask Priya%% and [sat](http://e.org) <!-- so --> down.').paragraph).toBe('He `ran` home and [sat](http://e.org) down.');
    expect(sent('> He ran %%ask%% home.').paragraph).toBe('> He ran home.');
  });
  test('neither has the paragraph before it; one that is all comment is passed over', () => {
    expect(sent('One %%x%% here.\n\n%%y and z%%\n\nTwo.', 2).before).toBe('One here.');
  });
  test('a comment that goes on over paragraphs hides each of them', () => {
    const doc = 'One %%a\n\nb\n\nc%% two.\n\nThree.';
    expect([0, 1, 2, 3].map((n) => sent(doc, n).paragraph.trim())).toEqual(['One', '', 'two.', 'Three.']);
    expect(sent('One.\n\nTwo %%a\n\nb', 2).paragraph).toBe('');
  });
  test('after a comment of which nobody can say where it ends, nothing is sent', () => {
    expect(sent('One %%a `b%% c.\n\nd').paragraph.trim()).toBe('One');
    expect(sent('One %%a `b%% c.\n\nd', 1).paragraph).toBe('');
  });
  test('after a lone backtick, a comment that begins on that line and ends on another one hides what the editor hides', () => {
    expect(sent('It`s so %%x\ny %% z %%%% w\n\nTwo.').paragraph).not.toMatch(/[xyzw]\b/);
    expect(sent('It`s so %%x%% z.\n\nTwo.').paragraph).toBe('It`s so z.');
  });
  test('in a block of HTML, nothing after a mark of a comment is sent', () => {
    expect(sentIn('<div># a %%x\nI <3 y%% z</div>\n\nTwo.')({ from: 0, to: 27, text: '<div># a %%x\nI <3 y%% z</di', before: '' }).paragraph.trim()).toBe('<div># a');
  });
  test('a tag in a comment of HTML keeps that comment open in the editor, so a mark after it closes nothing', () => {
    // As it came from the random notes of replay/hidden/: the editor shows all of "x" as a comment.
    const doc = '> <!--\n> <div>\n> a\n> </div>\n> -->\n> \n> > > [!note] b c d\n> > > e f <!-- g h --> i j\n> > k | l\n> > --|--\n> > m | n\n> > [r]: http://e.org/o\n> \n> p %%q r%% x\n\nx x x\nx x\n<name> x x';
    expect(withoutComments(doc)).not.toMatch(/\bx\b/);
    expect(hiddenIn(doc).shown).not.toMatch(/\bx\b/);
  });
  test('a comment that is not closed in a quote or a table hides the rest', () => {
    expect(sent('> One %%a\n> b').paragraph.trim()).toBe('> One');
    expect(sent('%% a | b\n--|--\nc | d').paragraph.trim()).toBe('');
    expect(sent('One `%%` two.').paragraph).toBe('One `%%` two.');
  });
  test('a mark that is open and has no comment near it stops no coaching', () => {
    expect(sent('It cost $$ and more.\n\nTwo.', 1).paragraph).toBe('Two.');
  });
  test('a mark in one block does not take the paragraphs after it away', () => {
    for (const mark of ['| a | b |\n| --- | --- |\n| c | 12 %%x%% |', '> [!note] a\n> b %%x\n> y%% c.', 'a %%x (y [z%%', 'a <!-- x\n\ny --> b', 'It was 100%% sure.', '> It was 100%% sure.', '```\n%% x\n```']) {
      const doc = `One.\n\n${mark}\n\nTwo.\n\nThree.`;
      const sentOf = sentIn(doc);
      const all = paragraphs(doc).map(sentOf);
      expect([mark, ...all.slice(-2).map((x) => x.paragraph)]).toEqual([mark, 'Two.', 'Three.']);
      expect(all.map((x) => `${x.before} ${x.paragraph}`).join(' ')).not.toMatch(/\bx\b/);
    }
  });
  test('a paragraph of which nothing is hidden has no reason, also where the reading of the whole piece leaves it out', () => {
    expect(sent('It`s so.\n\nTwo.').unclear).toBeNull();
  });
  test('says why a paragraph is not sent: a comment, or a mark with its line', () => {
    expect(notSent(sent('One.\n\n%%\nx\n\ny\n%%', 2).unclear)).toBe('This paragraph is in a comment, so it was not sent.');
    expect(notSent(sent('One.\n\nTwo %%x\n\ny', 2).unclear)).toBe('This paragraph was not sent. On line 3 it is not clear what “%%” hides, and this paragraph can be part of it. Close the mark there, or take it out.');
    const sentOf = sentIn('One.\n\nTwo %%x\n\ny\n\nz');
    const [, , y, z] = paragraphs('One.\n\nTwo %%x\n\ny\n\nz').map((p) => sentOf(p).unclear);
    expect(notCoached([y ?? 'short', z ?? 'short', 'comment'])).toBe('Not coached: 2 paragraphs, because on line 3 it is not clear what “%%” hides; 1 paragraph in a comment. Close the mark there, or take it out.');
    expect(notCoached(['short', 'short'])).toBe('Not coached: 2 paragraphs too short without their comments.');
    expect(notCoached([])).toBe('');
  });
  test('a quote over the place of a comment finds the words in the note; one that is also in the comment does not', () => {
    const { original, p } = sent('First.\n\nHe ran %%he ran home%% home to her.', 1);
    expect(original('ran home to')).toBe('ran %%he ran home%% home to');
    expect(p.text).toContain(original('ran home to') ?? '-');
    expect(original('home')).toBeNull();
    expect(original('to her')).toBe('to her');
  });
});
