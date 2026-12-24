// Did the writer change the words of a Quote, or only how they are written?
//
// The panel compares letters: a Quote that got a comma is not found any more,
// and its note reads as rewritten. That is a sign in the panel and no more. To
// tell a writer later "you rewrote this" wants more. Bold, a link, a comma, a
// capital, a curly quote from a linter or a corrected letter are no rewriting,
// and Obsidian itself changes a link when its file gets another name.
//
// So the words are compared as a reader hears them, each with the one that
// stands in its place now. In doubt nothing was rewritten. The data for the
// rule of near words is in the ledger of 0.9.0.
//
// No import from "obsidian".

import { UNSPACED } from './locate';

interface Word {
  said: string;
  from: number;
  to: number;
  /** One letter of a script without spaces. */
  isLetter: boolean;
}

/**
 * What stands in a text beside words, and the words. In turn: a link to a note,
 * a footnote, the address of a link, a tag of HTML, a sign by its name.
 */
const PIECES = /!?\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]|\[\^[^\]\s]+\]|\]\((?:[^()\n]|\([^()\n]*\))*\)|\]\[[^\]\n]*\]|<\/?[a-z](?!ttps?:|ailto:)[^<>\n]*>|&(?:#\w+|[a-z]+);|[\p{L}\p{M}\p{N}'’‘ʼ\u00AD\u200B-\u200D\u2060]+/giu;
const SILENT = /[\u00AD\u200B-\u200D\u2060]/g;
/** Stands for a link that shows the name of its file. */
const LINK = '\u0001';

const spoken = (s: string) => s.normalize('NFKC').toLowerCase().replace(SILENT, '').replace(/[’‘ʼ]/g, "'").replace(/^'+|'+$/g, '');

/** `said` as it stands in the text. */
function wordsIn(raw: string, from: number, to: number): Word[] {
  if (!UNSPACED.test(raw)) return [{ said: raw, from, to, isLetter: false }];
  const out: Word[] = [];
  let at = from;
  for (const c of raw) {
    const last = out.at(-1);
    if (UNSPACED.test(c) || !last || last.isLetter) out.push({ said: c, from: at, to: at + c.length, isLetter: UNSPACED.test(c) });
    else out[out.length - 1] = { ...last, said: last.said + c, to: at + c.length };
    at += c.length;
  }
  return out;
}

const WORD = /[\p{L}\p{M}\p{N}'’‘ʼ\u00AD\u200B-\u200D\u2060]+/gu;
/** Between two parts of one word: some letters of it are bold, or a link. */
const MARKS = /^[*_~=%[\]]*$/;

/** The words that a reader gets. With `named`, a link that shows the name of its file is one word, whatever the name. */
function wordsAsRead(text: string, named: boolean): Word[] {
  const out: Word[] = [];
  let end = 0;
  let isOneWord = false;
  for (const m of text.matchAll(PIECES)) {
    const [raw, file, shown] = m;
    const [from, to] = [m.index, m.index + raw.length];
    isOneWord &&= MARKS.test(text.slice(end, from));
    end = to;
    if (raw.startsWith('![[')) continue;
    let words: Word[] = [];
    if (file === undefined) words = /^[^!<&[\]]/.test(raw) ? wordsIn(raw, from, to) : [];
    else if (shown === undefined && named) words = [{ said: LINK, from, to, isLetter: false }];
    else words = [...(shown ?? file).matchAll(WORD)].flatMap(([w]) => wordsIn(w, from, to));
    const [first] = words;
    const last = out.at(-1);
    if (isOneWord && last && first && ![last, first].some((w) => w.isLetter || w.said === LINK)) {
      out.pop();
      words = [{ ...first, said: last.said + first.said, from: last.from }, ...words.slice(1)];
    }
    out.push(...words);
    if (words.length) isOneWord = true;
  }
  return out.map((w) => (w.said === LINK ? w : { ...w, said: spoken(w.said) })).filter((w) => w.said);
}

const lineOf = (words: Word[]) => ` ${words.map((w) => w.said).join(' ')} `;

/** Which letters a word has, a bit for each. Two words with other letters are far apart, and most are. */
function lettersOf(word: string): number {
  let bits = 0;
  for (let i = 0; i < word.length; i++) bits |= 1 << (word.charCodeAt(i) & 31);
  return bits;
}

function ones(bits: number): number {
  let n = 0;
  for (let left = bits; left; left &= left - 1) n++;
  return n;
}

/** Letters put in, left out, changed or swapped with the next one, up to 3. */
function lettersApart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2 || ones(lettersOf(a) ^ lettersOf(b)) > 4) return 3;
  let two: number[] = [];
  let one = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min((one[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (one[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, (two[j - 2] ?? 0) + 1);
      row.push(n);
    }
    [two, one] = [one, row];
  }
  return Math.min(3, one[b.length] ?? 3);
}

/** From so many letters on, two of them can be wrong ("definately"). A short form leaves out two: "can't". */
const TWO_WRONG = 5;
const isNear = (a: string, b: string) => a !== LINK && b !== LINK && lettersApart(a, b) <= (Math.max(a.length, b.length) >= TWO_WRONG || `${a}${b}`.includes("'") ? 2 : 1);
/** "every day" and "everyday", "it is" and "it's". */
const isJoined = (a: string, b: string, one: string) => Math.abs(a.length + b.length - one.length) <= 2 && lettersApart(`${a}${b}`, one) <= (one.includes("'") ? 2 : 1);

/** Two paragraphs of 500 words. Longer ones, with changes at both ends, are not compared. */
const MOST_STEPS = 250_000;
const SAME = 0;
const NEAR = 1;
const GONE = 2;
const CHANGED = 3;

/**
 * Does another word stand where one of these stood, or none, or one more among
 * them? `from` and `to` count the words of `was`. The cheapest way to make one
 * text of the other says which word took the place of which.
 */
function isChanged(was: Word[], now: Word[], from: number, to: number): boolean {
  let head = 0;
  while (head < was.length && head < now.length && was[head]?.said === now[head]?.said) head++;
  let tail = 0;
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail]?.said === now[now.length - 1 - tail]?.said) tail++;
  const a = was.slice(head, was.length - tail);
  const b = now.slice(head, now.length - tail);
  const wide = b.length + 1;
  if ((a.length + 1) * wide > MOST_STEPS) return false;
  const costs = new Uint32Array((a.length + 1) * wide);
  /** How each place was come to: so many words of the one, so many of the other, and what it is. */
  const steps = new Uint8Array(costs.length);
  for (let i = 0; i <= a.length; i++) {
    for (let j = 0; j <= b.length; j++) {
      if (!i && !j) continue;
      let least = Infinity;
      let step = 0;
      const take = (m: number, n: number, kind: number) => {
        const cost = (costs[(i - m) * wide + j - n] ?? 0) + kind;
        if (cost < least) [least, step] = [cost, m * 16 + n * 4 + kind];
      };
      const [x, y] = [a[i - 1], b[j - 1]];
      const [w, v] = [a[i - 2], b[j - 2]];
      if (x && y) {
        if (x.said === y.said) take(1, 1, SAME);
        else take(1, 1, !x.isLetter && !y.isLetter && isNear(x.said, y.said) ? NEAR : x.isLetter && y.isLetter ? GONE : CHANGED);
        if (w && !w.isLetter && !x.isLetter && isJoined(w.said, x.said, y.said)) take(2, 1, NEAR);
        if (v && !v.isLetter && !y.isLetter && isJoined(v.said, y.said, x.said)) take(1, 2, NEAR);
      }
      if (x) take(1, 0, GONE);
      if (y) take(0, 1, GONE);
      costs[i * wide + j] = least;
      steps[i * wide + j] = step;
    }
  }
  let letters = 0;
  for (let i = a.length, j = b.length; i > 0 || j > 0;) {
    const step = steps[i * wide + j] ?? 0;
    const [m, n, kind] = [step >> 4, (step >> 2) & 3, step & 3];
    const at = head + i - m;
    // A word put in counts only between two of these.
    if (kind >= GONE && (m ? at >= from && at < to : at > from && at < to)) {
      if ((m ? a[i - 1] : b[j - 1])?.isLetter) letters++;
      else return true;
    }
    i -= m;
    j -= n;
  }
  return letters > 1;
}

/** One text, read once for its words. */
export class AsRead {
  private readonly texts = new Map<boolean, { words: Word[]; line: string }>();
  constructor(private readonly text: string) {}

  private read(named: boolean) {
    let got = this.texts.get(named);
    if (!got) {
      const words = wordsAsRead(this.text, named);
      this.texts.set(named, got = { words, line: lineOf(words) });
    }
    return got;
  }

  /**
   * Did the writer change these words of a paragraph? `now` is that paragraph
   * as it stands in this text. What stands anywhere in this text was not
   * rewritten: it moved.
   */
  reworded(quote: string, paragraph: string, now: string): boolean {
    const at = paragraph.indexOf(quote);
    if (at < 0) return false;
    return (paragraph.includes('[[') ? [false, true] : [false]).every((named) => {
      const was = wordsAsRead(paragraph, named);
      const from = was.findIndex((w) => w.to > at);
      const next = was.findIndex((w) => w.from >= at + quote.length);
      const to = next < 0 ? was.length : next;
      if (from < 0 || from >= to || this.read(named).line.includes(lineOf(was.slice(from, to)))) return false;
      return isChanged(was, wordsAsRead(now, named), from, to);
    });
  }

  /** Do so many words in a row have this code? */
  hasCode(code: string, codeOf: (words: string) => string): boolean {
    const { words } = this.read(false);
    const count = parseInt(code, 10);
    const own = code.slice(code.indexOf('.') + 1);
    for (let i = 0; count > 0 && i + count <= words.length; i++) if (codeOf(lineOf(words.slice(i, i + count))) === own) return true;
    return false;
  }
}

/** How many words a Quote has, and their code: not the letters, so that a comma put in does not hide that the old words are back. */
export function codeOfWords(quote: string, codeOf: (words: string) => string): string {
  const words = wordsAsRead(quote, false);
  return `${words.length}.${codeOf(lineOf(words))}`;
}
