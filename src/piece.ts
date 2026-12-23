// A note as one piece: the prose that is read, cut into numbered parts, and
// what is left out. hidden.ts decides what is left out, before anything is cut.
//
// Where a quotation, a table, code or a picture stands, the model is told that
// one stands there, so that it does not miss what the writer can see.
//
// No import from "obsidian".

import { HOLE, STANDS_FOR, hiddenIn } from './hidden';
import type { Seen, Skipped, Unclear } from './hidden';
import { hash } from './merge';

export type { Skipped } from './hidden';

export interface Unit {
  from: number;
  to: number;
  /** As the model gets it: without what is hidden, and without marks. */
  text: string;
  /** With those of the headings before it. */
  words: number;
  /** What stands before it: headings, and things that are not read. */
  before: string[];
}

export interface Piece {
  units: Unit[];
  /** All words that go to the model. */
  words: number;
  /** An upper guess at the tokens of all units. */
  cost: number;
  skipped: Partial<Record<Skipped, number>>;
  /** The words in all that is skipped. */
  skippedWords: number;
  /** Where text is not read because nobody can say what a mark hides. */
  unclear: Unclear[];
  /** Names the prose, so that a later look can say whether it changed. */
  mark: string;
}

const LINKS = /\[\[[^\]\n]*\]\]|\[[^\]\n]*\]\([^)\n]*\)/g;
/** Marks of Markdown that are no words. */
const MARKS = new RegExp([
  / \^[\w-]+(?=\n|$)/, // names of blocks
  /\[\[|\]\]/, new RegExp(`\\[(?=[^\\]\\n]{0,400}\\]${HOLE})|\\](?=${HOLE})`), // links, but not their words
  /\*{1,3}(?=\S)/, /(?<=\S)\*{1,3}/, /~~/, /==/, /`+/, /(?<![\p{L}\p{N}])_{1,2}(?=\S)/u, /(?<=\S)_{1,2}(?![\p{L}\p{N}])/u,
].map((r) => r.source).join('|'), 'gu');
const HOLES = new RegExp(HOLE, 'g');
const SIGNS = new RegExp(`[${Object.keys(STANDS_FOR).join('')}]`, 'g');

/** A piece of what is shown, as the model gets it. */
const cleaned = (shown: string) => shown.replace(MARKS, '').replace(HOLES, '').replace(SIGNS, (s) => STANDS_FOR[s] ?? '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim();
/** Its words. What stands for code or a formula is not one. */
const wordsIn = (shown: string) => countWords(shown.replace(MARKS, '').replace(HOLES, '').replace(SIGNS, ' '));

/** Text as it is compared: no case, no accents, one kind of quote mark and dash, one space. */
const loose = (text: string) => text.replace(/[‘’‚‛`´]/g, "'").replace(/[“”„‟«»]/g, '"').replace(/[‐-―−]/g, '-').replace(/…/g, '...')
  .normalize('NFD').replace(/[\u0300-\u036f\u00ad\u200b]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Is this phrase in the text, whatever its case and marks? */
export const holdsPhrase = (text: string, phrase: string) => loose(text).includes(loose(phrase));

const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}][\p{L}\p{N}\p{M}'’-]*/gu;
export const countWords = (text: string) => text.match(WORD)?.length ?? 0;

const ASCII = 1 / 3.6;
const OTHER = 1.1;
/**
 * An upper guess at the tokens in a text. No server says in advance how it
 * counts. English has about four letters to a token. Other scripts can have
 * one letter or less, so they count in full.
 */
export function costOf(text: string): number {
  let ascii = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 0x250) ascii++;
  return Math.ceil(ascii * ASCII + (text.length - ascii) * OTHER);
}

/** A piece is read in about this many parts; a short one in parts of this cost. */
const PARTS = 40;
const MOST_PARTS = 48;
const LEAST_COST = 80;

/** For each place, what all before it costs. What is hidden costs nothing. */
function sumOf(shown: string): Float64Array {
  const sum = new Float64Array(shown.length + 1);
  for (let i = 0; i < shown.length; i++) sum[i + 1] = (sum[i] ?? 0) + (shown[i] === HOLE ? 0 : shown.charCodeAt(i) < 0x250 ? ASCII : OTHER);
  return sum;
}

/** Cut a long run where a line, a sentence or at least a word ends. */
function cuts(shown: string, sum: Float64Array, from: number, to: number, size: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const cost = (a: number, b: number) => (sum[b] ?? 0) - (sum[a] ?? 0);
  let start = from;
  while (cost(start, to) > size * 1.6) {
    let least = 0;
    for (let step = 2 ** Math.ceil(Math.log2(to - start)); step >= 1; step /= 2) if (start + least + step < to && cost(start, start + least + step) < size) least += step;
    const near = shown.slice(start + least, Math.min(to, start + least * 2));
    const end = [/\n/, /[.!?…।][)"'”’]*\s|[。！？]/, /\s/].map((r) => r.exec(near)).find((m) => m !== null);
    const length = least + (end ? end.index + end[0].length : 0);
    out.push({ from: start, to: start + length });
    start += Math.max(1, length);
  }
  out.push({ from: start, to });
  return out;
}

const TOLD = /^(?:quote|table|code block|formula|picture|HTML block)$/;

/** `isSplit`: a heading, or a thing that is not read, begins a new part. In a note with very many of them they stand inside the parts. */
function unitsOf({ shown, blocks }: Seen, sum: Float64Array, size: number, isSplit: boolean): Unit[] {
  const units: Unit[] = [];
  let before: string[] = [];
  let headings = { from: 0, to: 0, words: 0 };
  let open: Unit | null = null;
  const clear = () => {
    before = [];
    headings = { from: 0, to: 0, words: 0 };
  };
  /** Headings with no text of their own: a contents page, or the last line of a note. */
  const flush = () => {
    if (headings.words) units.push({ from: headings.from, to: headings.to, words: headings.words, text: before.filter((b) => b.startsWith('Heading: ')).join('\n'), before: [] });
    clear();
  };
  for (const b of blocks) {
    if (b.kind !== 'text') {
      if (b.kind === 'heading') {
        const raw = shown.slice(b.from, b.to);
        const words = wordsIn(raw);
        if (words) {
          before.push(`Heading: ${cleaned(raw).replace(/^[\s#]+|[\s#]+$/g, '')}`);
          headings = { from: headings.words ? headings.from : b.from, to: b.to, words: headings.words + words };
        }
      } else if (TOLD.test(b.kind) && before.length < 8) {
        const told = `(Here stands a ${b.kind}. It is not shown to you.)`;
        if (before.at(-1) !== told) before.push(told);
      }
      if (isSplit) open = null;
      if (headings.words && costOf(before.join('\n')) > size) {
        flush();
        open = null;
      }
      continue;
    }
    for (const c of cuts(shown, sum, b.from, b.to, size)) {
      const raw = shown.slice(c.from, c.to);
      const text = cleaned(raw);
      const words = wordsIn(raw);
      if (!words) continue;
      const from = c.from + raw.search(new RegExp(`[^\\s${HOLE}]`));
      if (open && costOf(open.text) + costOf(text) <= size * 1.3 && costOf(open.text) < size) {
        open.to = c.to;
        open.text = [open.text, ...before, text].join('\n');
        open.words += words + headings.words;
      } else {
        open = { from, to: c.to, text, words: words + headings.words, before };
        units.push(open);
      }
      clear();
    }
  }
  flush();
  return units;
}

export function pieceOf(doc: string): Piece {
  const seen = hiddenIn(doc);
  const { shown, holes } = seen;
  const skipped: Piece['skipped'] = {};
  let skippedWords = 0;
  const skip = (kind: Skipped, words: number) => {
    skipped[kind] = (skipped[kind] ?? 0) + 1;
    skippedWords += words;
  };
  // The small number of a footnote is not a thing that is missed.
  for (const h of holes) if (!/^\[\^[^\]\n]*\]$/.test(doc.slice(h.from, h.to))) skip(h.kind, countWords(doc.slice(h.from, h.to)));
  const blocks = seen.blocks.filter((b) => {
    if (b.kind !== 'text') return true;
    const words = wordsIn(shown.slice(b.from, b.to));
    if (!words) return false;
    // A line of links only is a way to somewhere else, not prose.
    let left = shown.slice(b.from, b.to);
    for (const m of doc.slice(b.from, b.to).matchAll(LINKS)) left = left.slice(0, m.index) + HOLE.repeat(m[0].length) + left.slice(m.index + m[0].length);
    if (wordsIn(left)) return true;
    skip('line of links', words);
    return false;
  });
  const prose = blocks.filter((b) => b.kind === 'text' || b.kind === 'heading').map((b) => cleaned(shown.slice(b.from, b.to)));
  const cost = costOf(prose.join('\n'));
  let size = Math.max(LEAST_COST, cost / PARTS);
  const sum = sumOf(shown);
  let units = unitsOf({ ...seen, blocks }, sum, size, true);
  while (units.length > MOST_PARTS && size < cost) {
    size *= 1.25;
    units = unitsOf({ ...seen, blocks }, sum, size, false);
  }
  return {
    units,
    words: units.reduce((n, u) => n + u.words, 0),
    cost,
    skipped,
    skippedWords,
    unclear: seen.unclear,
    mark: hash(prose.join('\n').replace(/\s+/g, ' ')),
  };
}

/**
 * The first words of a part as they stand in the note: enough to find it
 * again. Parts can begin with the same words, so then it takes more of them.
 */
export function openingOf(doc: string, { from, to }: { from: number; to: number }): string {
  const words = (count: number, end: number) => new RegExp(`^\\s*(?:\\S+\\s+){0,${count - 1}}\\S+`).exec(doc.slice(from, end))?.[0].trim() ?? '';
  const short = words(8, Math.min(to, from + 400)).slice(0, 80);
  const isOnly = (text: string) => doc.indexOf(text) === doc.lastIndexOf(text);
  if (!short || isOnly(short)) return short;
  for (let n = 12; n <= 60; n += 4) {
    const longer = words(n, from + 600).slice(0, 400);
    if (isOnly(longer)) return longer;
  }
  return short;
}

/**
 * Where each part begins now, by its first words; null when they are gone. Two
 * parts can begin alike, so each is looked for after the one before it. One
 * that is not there was perhaps moved: then any place counts that no other has.
 */
export function partsNow(parts: { opening: string }[], doc: string): (number | null)[] {
  const found: (number | null)[] = [];
  let after = 0;
  for (const { opening } of parts) {
    const i = opening ? doc.indexOf(opening, after) : -1;
    found.push(i < 0 ? null : i);
    if (i >= 0) after = i + opening.length;
  }
  const taken = new Set(found);
  return found.map((at, n) => {
    if (at !== null) return at;
    const opening = parts[n]?.opening ?? '';
    for (let i = opening ? doc.indexOf(opening) : -1; i >= 0; i = doc.indexOf(opening, i + 1)) {
      if (taken.has(i)) continue;
      taken.add(i);
      return i;
    }
    return null;
  });
}

const PLURALS: Partial<Record<string, string>> = { 'line of links': 'lines of links', 'link address': 'link addresses', 'inline code': 'inline codes', 'unclear text': 'unclear texts' };
/** What was not read, in words: "1 table, 2 quotes". */
export const describeSkipped = (skipped: Piece['skipped']): string =>
  Object.entries(skipped).map(([kind, n]) => `${n} ${n === 1 ? kind : PLURALS[kind] ?? `${kind}s`}`).join(', ');
