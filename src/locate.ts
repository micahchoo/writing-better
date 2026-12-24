// Where a coached paragraph and a Quote are in the text now.
//
// Every keystroke asks this for each stored note, several times over: the
// panel, the marks, the cursor. So the answers for one text are kept until the
// text changes. The next text starts from them: a phrase is searched for only
// around the edit, and only a changed paragraph is read again. Until 0.3.0 each question split the whole note again, which took 350 ms
// a keystroke on a note of 150 paragraphs. No import from "obsidian".

import { paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';

export interface Place {
  text: string;
  from: number;
}

export interface Span {
  from: number;
  to: number;
}

interface Anchored {
  quote: string;
  /** More words of the paragraph that the note is about, in places of their own. */
  also?: { quote: string }[];
  paragraph: string;
}

/** Share of words two texts must have in common to be one paragraph, edited. */
const SAME_PARAGRAPH = 0.3;

/** So many words in a row do not stand in two paragraphs by chance. */
export const LONG_ENOUGH = 8;

/** Scripts that put no space between words. */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/u;
const PARTS = new RegExp(`${UNSPACED.source}|(?:(?!${UNSPACED.source})[\\p{L}\\p{M}\\p{N}'\u200C\u200D])+`, 'gu');

/** Each two letters that stand side by side. One letter changed leaves the others as they were, and one alone stands in every text. */
function pairsOf(run: string): string[] {
  const letters = Array.from(run);
  return letters.length < 2 ? letters : letters.slice(1).map((c, i) => `${letters[i]}${c}`);
}

/**
 * The words of a text, to compare it with another. A vowel sign or another
 * mark is a part of its word. Where no space shows the words, pairs of letters
 * stand for them.
 */
export function wordsOf(s: string): string[] {
  const text = s.toLowerCase();
  if (!UNSPACED.test(text)) return text.match(/[\p{L}\p{M}\p{N}'\u200C\u200D]+/gu) ?? [];
  return (text.match(PARTS) ?? []).flatMap((part) => (UNSPACED.test(part) ? pairsOf(part) : [part]));
}

/** In twelfths of a word: a word has about one and a half letters in Chinese, and about four in Thai. */
export const weightOf = (word: string): number => (/[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(word) ? 3 : UNSPACED.test(word) ? 8 : 12);

/** Every place `phrase` starts in `text`, from `from` up to `to`. The slice stops a search that finds nothing from running on to the end. */
function starts(text: string, phrase: string, from: number, to: number): number[] {
  const window = text.slice(from, to + phrase.length - 1);
  const out: number[] = [];
  for (let i = window.indexOf(phrase); i >= 0; i = window.indexOf(phrase, i + 1)) out.push(from + i);
  return out;
}

/** What two texts share at each end, so what was edited is the rest. */
function sharedEnds(a: string, b: string): { head: number; tail: number } {
  const most = Math.min(a.length, b.length);
  let head = 0;
  while (head < most && a.charCodeAt(head) === b.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < most - head && a.charCodeAt(a.length - 1 - tail) === b.charCodeAt(b.length - 1 - tail)) tail++;
  return { head, tail };
}

/** What a text hands to the one after it. */
interface Known {
  doc: string;
  words: ReadonlyMap<string, Set<string>>;
  places: ReadonlyMap<string, number[]>;
}

/** One text, and what was already found in it. */
class Located {
  readonly places = new Map<string, number[]>();
  private readonly ends: { head: number; tail: number };
  private became = new Map<string, Place | null>();
  private wholes = new Map<string, Place | null>();
  private shared = new Map<string, Uint32Array>();
  private spans = new WeakMap<Anchored, (Span | null)[]>();
  private split: { paragraphs: Paragraph[]; sizes: number[]; holding: Map<string, number[]> } | null = null;
  readonly words = new Map<string, Set<string>>();
  private bodyFrom: number | undefined;

  constructor(public doc: string, private readonly known: Known) {
    this.ends = sharedEnds(known.doc, doc);
  }

  private distinct(text: string): Set<string> {
    let set = this.words.get(text);
    if (!set) {
      set = this.known.words.get(text) ?? new Set(wordsOf(text));
      this.words.set(text, set);
    }
    return set;
  }

  /** Every place a phrase starts. A place in the text before this one still holds unless the edit touched it. */
  private placesOf(phrase: string): number[] {
    let all = this.places.get(phrase);
    if (all) return all;
    const before = this.known.places.get(phrase);
    if (!phrase) all = [0];
    else if (!before) all = starts(this.doc, phrase, 0, this.doc.length);
    else {
      const { head, tail } = this.ends;
      const moved = this.doc.length - this.known.doc.length;
      const tailWas = this.known.doc.length - tail;
      all = [
        ...before.filter((i) => i + phrase.length <= head),
        ...starts(this.doc, phrase, Math.max(0, head - phrase.length + 1), this.doc.length - tail),
        ...before.filter((i) => i >= tailWas).map((i) => i + moved),
      ];
    }
    this.places.set(phrase, all);
    return all;
  }

  private home(paragraph: string): number {
    return this.placesOf(paragraph)[0] ?? -1;
  }

  /** The paragraphs, and for each word the paragraphs that hold it. */
  private index() {
    if (this.split) return this.split;
    const all = paragraphs(this.doc);
    const holding = new Map<string, number[]>();
    const sizes = all.map((p, i) => {
      const words = this.distinct(p.text);
      for (const w of words) {
        const list = holding.get(w);
        if (list) list.push(i);
        else holding.set(w, [i]);
      }
      return words.size;
    });
    return (this.split = { paragraphs: all, sizes, holding });
  }

  paragraph(was: string): Place | null {
    const home = this.home(was);
    if (home >= 0) return { text: was, from: home };
    let found = this.became.get(was);
    if (found === undefined) {
      found = this.closest(was);
      this.became.set(was, found);
    }
    return found;
  }

  whole(was: string): Place | null {
    let found = this.wholes.get(was);
    if (found === undefined) {
      found = this.wholeOf(was);
      this.wholes.set(was, found);
    }
    return found;
  }

  private wholeOf(was: string): Place | null {
    const places = this.placesOf(was);
    const [first] = places;
    if (first === undefined || !was) return this.paragraph(was);
    const own = places.find((at) => this.isWhole(at, at + was.length));
    if (own !== undefined) return { text: was, from: own };
    // A sentence was added to it. Or it is a few words that also stand in another one.
    const longer = wordsOf(was).length >= LONG_ENOUGH ? this.holding(first) : this.closest(was);
    return longer ? { text: longer.text, from: longer.from } : { text: was, from: first };
  }

  /** Is this a paragraph from its first letter to its last? True only when the lines beside it show it. They are read for each key, and the note is not split for it. */
  private isWhole(from: number, to: number): boolean {
    const { doc } = this;
    const lineTo = (end: number) => doc.slice(doc.lastIndexOf('\n', end - 1) + 1, end);
    if (from > 0 && (doc[from - 1] !== '\n' || (from > 1 && lineTo(from - 1).trim() && !this.isAfterProperties(from)))) return false;
    if (to === doc.length) return true;
    if (doc[to] !== '\n') return false;
    const end = doc.indexOf('\n', to + 1);
    return !doc.slice(to + 1, end < 0 ? doc.length : end).trim();
  }

  /** Read once for a text: while the block is open, the search goes to the end of the note. */
  private isAfterProperties(at: number): boolean {
    this.bodyFrom ??= /^---[ \t]*\n(?:[^]*?\n)??---[ \t]*\n/.exec(this.doc)?.[0].length ?? 0;
    return this.bodyFrom === at;
  }

  /** For each paragraph, how many words it shares with `was`. */
  private sharedWith(was: string): Uint32Array {
    let shared = this.shared.get(was);
    if (!shared) {
      const { paragraphs: all, holding } = this.index();
      shared = new Uint32Array(all.length);
      for (const w of this.distinct(was)) for (const i of holding.get(w) ?? []) shared[i] = (shared[i] ?? 0) + 1;
      this.shared.set(was, shared);
    }
    return shared;
  }

  /** The paragraph sharing the most words with `was`, leaving out the words of `quote` on both sides. */
  private closest(was: string, quote = ''): Place | null {
    const { paragraphs: all, sizes: allSizes, holding } = this.index();
    const before = this.distinct(was);
    let count = before.size;
    let sizes = allSizes;
    let shared = this.sharedWith(was);
    const left = new Set(wordsOf(quote));
    if (left.size && left.size < before.size) {
      sizes = [...sizes];
      shared = shared.slice();
      for (const w of left) {
        const both = before.has(w);
        if (both) count--;
        for (const i of holding.get(w) ?? []) {
          sizes[i] = (sizes[i] ?? 0) - 1;
          if (both) shared[i] = (shared[i] ?? 0) - 1;
        }
      }
    }
    let best: Paragraph | null = null;
    let bestShare = SAME_PARAGRAPH;
    for (let i = 0; i < all.length; i++) {
      const share = (shared[i] ?? 0) / Math.max(count, sizes[i] ?? 0, 1);
      if (share >= bestShare) {
        bestShare = share;
        best = all[i] ?? null;
      }
    }
    return best && { text: best.text, from: best.from };
  }

  quotes(note: Anchored): (Span | null)[] {
    let spans = this.spans.get(note);
    if (spans === undefined) {
      spans = [note, ...(note.also ?? [])].map(({ quote }) => this.findQuote(quote, note.paragraph));
      this.spans.set(note, spans);
    }
    return spans;
  }

  private findQuote(quote: string, paragraph: string): Span | null {
    const home = this.home(paragraph);
    const inside = home >= 0 ? paragraph.indexOf(quote) : -1;
    if (inside >= 0) return { from: home + inside, to: home + inside + quote.length };
    if (!quote) return null;
    const places = this.placesOf(quote);
    const [first] = places;
    if (first === undefined) return null;
    const span = (from: number) => ({ from, to: from + quote.length });
    if (places.length === 1) return span(first);
    if (home >= 0) return null;
    // It repeats, so the rest of its paragraph must say which one is meant. The Quote has no say in that: if it was
    // rewritten, a paragraph much like its own that still holds it would win.
    const became = this.closest(paragraph, quote);
    const within = became?.text.indexOf(quote) ?? -1;
    if (became && within >= 0) return span(became.from + within);
    const piece = this.inPiece(places, paragraph);
    return piece === undefined ? null : span(piece);
  }

  /**
   * The place that stands in a piece split off from the paragraph, if one does.
   * The piece must read as it did: a paragraph that is only much like this one
   * is another paragraph, and the Quote in it is not this Quote.
   */
  private inPiece(places: number[], was: string): number | undefined {
    return places.find((at) => {
      const text = this.holding(at)?.text;
      return text !== undefined && was.includes(text);
    });
  }

  holding(offset: number): Paragraph | null {
    return this.index().paragraphs.find((p) => offset >= p.from && offset < p.to) ?? null;
  }
}

/** The text asked about last. One is enough: all the questions of a keystroke are about the text it made. */
let last = new Located('', { doc: '', words: new Map(), places: new Map() });

function located(doc: string): Located {
  if (doc === last.doc) last.doc = doc; // The same letters in another string: comparing it with itself next time is free.
  else last = new Located(doc, { doc: last.doc, words: last.words, places: last.places });
  return last;
}

/**
 * Where the note's Quote is in `doc` now, and after it each of its other
 * places. Inside its original paragraph if that paragraph is still there, or
 * inside the paragraph it became; otherwise anywhere, if it occurs once, or in
 * the piece that was split off from its paragraph.
 */
export const anchorsOf = (note: Anchored, doc: string): (Span | null)[] => located(doc).quotes(note);

/** The first of them that still stands: a note is open as long as one does. */
export const anchor = (note: Anchored, doc: string): Span | null => anchorsOf(note, doc).find((at) => at !== null) ?? null;

/**
 * The paragraph of `doc` that a coached paragraph became: itself if it is
 * still there, else the one sharing the most words with it, if enough do.
 */
export const currentParagraph = (doc: string, was: string): Place | null => located(doc).paragraph(was);

/**
 * The same, but always the whole paragraph as it stands now. `currentParagraph`
 * gives the old words also when a sentence was added before or after them.
 */
export const wholeParagraph = (doc: string, was: string): Place | null => located(doc).whole(was);

/** The text of the prose paragraph that holds this offset. */
export const paragraphHolding = (doc: string, offset: number): string | null => located(doc).holding(offset)?.text ?? null;
