import { describe, expect, test } from 'bun:test';
import { groupsFor, marksFor } from '../src/marks';
import { anchor, currentParagraph } from '../src/locate';
import { longNote, note, random, words } from './fixtures/long-note';
import { anchorNow, oldAnchor, oldCurrentParagraph } from './fixtures/old-matching';

const pick = <T>(rand: () => number, from: T[]): T => from[Math.floor(rand() * from.length)] as T;

/** One generated document, and paragraphs and Quotes that came from it, from an edit of it, or from nowhere. */
function generated(seed: number) {
  const rand = random(seed);
  const were: string[] = [];
  const blocks: string[] = rand() < 0.2 ? ['---\ntitle: the river and the stone\n---'] : [];
  const count = 1 + Math.floor(rand() * 14);
  for (let i = 0; i < count; i++) {
    const w = words(rand, 1 + Math.floor(rand() * 24));
    were.push(w.join(' '));
    const fate = rand();
    if (fate < 0.35) blocks.push(w.join(' '));
    else if (fate < 0.75) blocks.push(w.map((x) => (rand() < 0.4 ? pick(rand, words(rand, 3)) : x)).join(rand() < 0.1 ? '\n' : ' '));
    else if (fate < 0.8) blocks.push(`${w.join(' ')} and ${w.join(' ')}`);
    else if (fate < 0.85) blocks.push(`\`\`\`\n${w.join(' ')}\n\`\`\``);
    else if (fate < 0.9) blocks.push(`# ${w.join(' ')}`);
    if (rand() < 0.15 && blocks.length) blocks.push(pick(rand, blocks));
  }
  were.push('', '— …', 'Élan naïve “river” DON’T don\'t STONE', words(rand, 9).join(' ').toUpperCase());
  return { doc: blocks.join(pick(rand, ['\n\n', '\n\n\n', '\n'])), were, rand };
}

/** A keystroke, a deletion, or a paste that repeats a part of the text. */
function edited(doc: string, rand: () => number): string {
  const at = Math.floor(rand() * (doc.length + 1));
  const kind = rand();
  if (kind < 0.3) return doc.slice(0, at) + doc.slice(at + 1);
  if (kind < 0.4) return doc.slice(0, at) + doc.slice(at + Math.floor(rand() * 60));
  if (kind < 0.5) return doc.slice(0, at) + doc.slice(Math.floor(at / 2), Math.floor(at / 2) + 80) + doc.slice(at);
  return doc.slice(0, at) + pick(rand, ['a', ' ', '\n', '\n\n', 'river ']) + doc.slice(at);
}

describe('matching gives the answers 0.2.0 gave, but for a repeated Quote in an edited paragraph', () => {
  test('on 800 generated documents, each also changed by one edit at a time', () => {
    let fuzzy = 0;
    let missed = 0;
    let found = 0;
    for (let seed = 1; seed <= 800; seed++) {
      const g = generated(seed);
      let doc = g.doc;
      const kept = [note('a', 'aa', 'aaa aaaa'), note('b', '', 'nowhere'), ...g.were.map((was) => note('k', was.split(' ').slice(0, 1 + Math.floor(g.rand() * 3)).join(' '), was))];
      for (let key = 0; key < 5; key++) {
        for (const n of kept) expect(anchor(n, doc)).toEqual(anchorNow(n, doc));
        for (const was of g.were) {
          const want = oldCurrentParagraph(doc, was);
          expect(currentParagraph(doc, was)).toEqual(want);
          if (!want) missed++;
          else if (want.text !== was) fuzzy++;
          const w = was.split(' ');
          const from = Math.floor(g.rand() * w.length);
          const n = note('n', w.slice(from, from + 1 + Math.floor(g.rand() * 4)).join(' '), was);
          expect(anchor(n, doc)).toEqual(anchorNow(n, doc));
          if (oldAnchor(n, doc) === null && anchor(n, doc)) found++;
        }
        doc = edited(doc, g.rand);
      }
    }
    // The generator must reach the hard cases, or the agreement means nothing.
    expect(fuzzy).toBeGreaterThan(2500);
    expect(missed).toBeGreaterThan(2500);
    expect(found).toBeGreaterThan(200);
  }, 30_000);

  test('runs of one letter, where a phrase overlaps itself and the edit', () => {
    const rand = random(11);
    const phrases = ['a', 'aa', 'aaa', 'aab', 'aba', 'baab', 'aaaaaa'].map((q) => note(q, q, `${q} elsewhere`));
    let doc = 'aaabaab aaaa\n\nabaaba';
    for (let i = 0; i < 4000; i++) {
      for (const n of phrases) expect(anchor(n, doc)).toEqual(anchorNow(n, doc));
      const at = Math.floor(rand() * (doc.length + 1));
      doc = rand() < (doc.length > 24 ? 0.7 : 0.3) ? doc.slice(0, at) + doc.slice(at + 1 + Math.floor(rand() * 3)) : doc.slice(0, at) + pick(rand, ['a', 'b', 'aa', ' ', '\n\n']) + doc.slice(at);
    }
  });

  test('switching between two documents does not mix their answers', () => {
    const a = generated(3);
    const b = generated(4);
    for (let i = 0; i < 3; i++) {
      for (const g of [a, b]) for (const was of [...a.were, ...b.were]) expect(currentParagraph(g.doc, was)).toEqual(oldCurrentParagraph(g.doc, was));
    }
  });
});

test('a keystroke in 150 coached paragraphs, half edited, costs under 16 ms', () => {
  const { doc, coachings } = longNote(150);
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const typed = `${doc.slice(0, 40)}${'a'.repeat(i)}${doc.slice(40)}`;
    const start = performance.now();
    groupsFor(coachings, typed);
    marksFor(coachings, typed, null);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  expect(times[10]).toBeLessThan(16);
});
