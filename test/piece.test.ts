import { describe, expect, test } from 'bun:test';
import { costOf, countWords, describeSkipped, openingOf, partsNow, pieceOf } from '../src/piece';

const S = 'The harbour was quiet that morning and very cold for the men who worked there all winter long.';
const said = (doc: string) => pieceOf(doc).units.map((u) => [...u.before, u.text].join('\n')).join('\n');

describe('what of a note is read', () => {
  test('prose, lists and headings are; what is private, quoted or not prose is not', () => {
    const doc = `---\ntitle: Secret title\n---\n# The harbour\n${S}\n\n> Someone else said this.\n> And this.\n\n- first nets\n- then boats\n\n| a | cell |\n|---|---|\n| b | c |\n\n\`\`\`js\nconst code = 1;\n\`\`\`\n\n%% my private doubt %%\n\n%%\nA long doubt.\n\nAnd more of it.\n%%\n\n<!-- hidden -->\n\n$$\nx^2\n$$\n\n<div>markup</div>\n\n![[boat.png]]\n\n[^1]: A footnote text.\n\nThe end%%not this%% came[^1] early. ^block-1\n`;
    const text = said(doc);
    for (const no of ['Secret', 'Someone', 'cell', 'const', 'doubt', 'more of it', 'hidden', 'x^2', 'markup', 'boat.png', 'footnote text', 'not this', 'block-1']) expect(text).not.toContain(no);
    for (const yes of ['Heading: The harbour', S, 'first nets', 'The end came early.', 'Here stands a quote', 'Here stands a table']) expect(text).toContain(yes);
    expect(text).not.toContain('Here stands a comment');
    expect(describeSkipped(pieceOf(doc).skipped)).toBe('1 property block, 1 quote, 1 table, 1 code block, 4 comments, 1 formula, 1 HTML block, 1 picture, 1 footnote');
  });
  test('a comment that nothing closes hides the rest, as in the editor of Obsidian, also in a sentence', () => {
    expect(said(`${S}\n\n%%\nprivate\n\nstill private`)).not.toContain('private');
    expect(said(`It was %%not sure.\n\n${S}`)).toBe('It was');
    // A per cent sign, typed twice.
    expect(said(`It was 100%% sure.\n\n${S}`)).toBe(`It was 100%% sure.\n${S}`);
  });
  test('a long comment does not change how the prose around it is cut', () => {
    const prose = Array.from({ length: 9 }, () => S);
    const units = (doc: string) => pieceOf(doc).units.map((u) => u.text.replace(/\s+/g, ' '));
    expect(units(prose.join(' ').replace('. ', `. %%${`${S} `.repeat(40)}%% `))).toEqual(units(prose.join(' ')));
  });
  test('properties that nothing closes hide all, as in the editor of Obsidian; a line of dashes further down hides nothing', () => {
    expect(said(`---\n${S}`)).toBe('');
    expect(said(`One.\n\n---\n${S}`)).toContain(S);
  });
  test('every word of the prose is in exactly one part, whatever the shape of the note', () => {
    const word = (n: number) => `w${n.toString(36)}x`;
    let n = 0;
    const sentence = (k: number) => `${Array.from({ length: k }, () => word(n++)).join(' ')}. `;
    const docs = [
      Array.from({ length: 300 }, () => sentence(3)).join('\n\n'),
      Array.from({ length: 900 }, () => sentence(9)).join(''),
      Array.from({ length: 400 }, () => sentence(8)).join('\n'),
      Array.from({ length: 120 }, (_, i) => `## H\n\n${sentence(4 + (i % 60))}`).join('\n\n'),
      sentence(5000),
      sentence(1),
    ];
    for (const doc of docs) {
      const { units } = pieceOf(doc);
      const read = units.flatMap((u) => u.text.match(/w\w+x/g) ?? []);
      expect(read).toEqual(doc.match(/w\w+x/g) ?? []);
      expect(units.length).toBeLessThanOrEqual(48);
      for (const u of units) expect(u.text.replace(/\s+/g, ' ')).toBe(doc.slice(u.from, u.to).replace(/## H/g, 'Heading: H').replace(/\s+/g, ' ').trim());
    }
  });
  test('text with no spaces is cut too', () => {
    const { units, words } = pieceOf('港は静かだった。'.repeat(700));
    expect(words).toBe(4900);
    expect(units.length).toBeGreaterThan(20);
    expect(units.every((u) => costOf(u.text) < 500)).toBe(true);
  });
  test('an empty note has no parts', () => {
    expect([pieceOf('').units, pieceOf('![[x.png]]\n\n[[A]] [[B]]').units]).toEqual([[], []]);
  });
  test('headings are sent, so they are counted, also where no text follows them, and they make parts when they are long', () => {
    expect(pieceOf(`# One two\n\n${S}\n\n## The end`)).toMatchObject({ words: 2 + countWords(S) + 2, units: [{ before: ['Heading: One two'] }, { text: 'Heading: The end' }] });
    const long = pieceOf(Array.from({ length: 400 }, (_, i) => `## Heading ${i} ${S}`).join('\n\n'));
    expect(long.words).toBe(400 * (2 + countWords(S)));
    expect(Math.max(...long.units.map((u) => costOf([...u.before, u.text].join('\n'))))).toBeLessThan(long.cost / 10);
  });
  test('a line of links is counted as left out', () => {
    const { skipped, skippedWords } = pieceOf(`${S}\n\n[[Other note]] [[Third]]\n\n${S}`);
    expect([describeSkipped(skipped), skippedWords]).toEqual(['1 line of links', 3]);
  });
  test('code and a formula in a sentence leave a sign for the model, so that it does not miss a word', () => {
    expect(said('Run `npm x`, then add $a+b$ to it. See http://e.org/a.')).toBe('Run (code), then add (formula) to it. See (link).');
  });
  test('the mark changes with the prose, and not with a comment or a property', () => {
    expect(pieceOf(`${S}\n\nMore.`).mark).not.toBe(pieceOf(`${S}\n\nLess.`).mark);
    expect(pieceOf(`---\na: 1\n---\n${S}`).mark).toBe(pieceOf(`---\na: 2\n---\n${S}`).mark);
  });
  test('words are counted in scripts that join letters with marks', () => {
    expect(countWords("मैं घर जाता हूँ and don't stop")).toBe(7);
  });
});

describe('where a part begins now', () => {
  const P = ['The boat cost him everything.', 'My aunt kept bees.', 'The boat cost him everything.', 'We ate bread.'];
  const parts = P.map((p) => ({ opening: openingOf(p, { from: 0, to: p.length }) }));
  const now = (ps: (string | undefined)[]) => { const doc = ps.join('\n\n'); return partsNow(parts, doc).map((at) => (at === null ? null : doc.slice(0, at).split('\n\n').length - 1)); };
  test('two parts that begin alike are two places', () => {
    expect(now(P)).toEqual([0, 1, 2, 3]);
  });
  test('text before it, a moved part and a changed one', () => {
    expect(now(['New.', ...P])).toEqual([1, 2, 3, 4]);
    expect(now([P[3], P[0], P[1], P[2]]).sort()).toEqual([0, 1, 2, 3]);
    expect(now([P[0], 'My uncle kept hens.', P[2], P[3]])).toEqual([0, null, 2, 3]);
    expect(now([P[0], P[1], P[3]])).toEqual([0, 1, null, 2]);
  });
  test('parts that begin with the same words are told apart by more of them, so that a deleted one leads nowhere', () => {
    const ps = ['Anna', 'Bela', 'Cora'].map((name) => `I remember the year that we all went down to the harbour with ${name} and the dog.`);
    const doc = ps.join('\n\n');
    const like = ps.map((p) => ({ opening: openingOf(doc, { from: doc.indexOf(p), to: doc.indexOf(p) + p.length }) }));
    const after = ps.slice(1).join('\n\n');
    expect(partsNow(like, after)).toEqual([null, 0, after.indexOf(ps[2] ?? '-')]);
  });
  test('a part with no words to find it by is nowhere', () => {
    expect(partsNow([{ opening: '' }], 'x')).toEqual([null]);
  });
});
