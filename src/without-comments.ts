// A paragraph as coaching sends it: as it stands in the note, but without its
// comments. Notes and quotes stay with the paragraph as it is in the note, so
// a quote must find its way back there.
//
// No import from "obsidian".

import { HOLE, hiddenIn, withoutComments } from './hidden';
import type { Unclear } from './hidden';
import { paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';

export interface Sent {
  /** Empty when all of the paragraph is hidden. */
  paragraph: string;
  /** Why some of it can be hidden; null when it is only in a comment, or not hidden. */
  unclear: Unclear | null;
  /** The nearest paragraph before it that is not in a comment. */
  before: string;
  /** The words in the note for a quote from `paragraph`; null when they stand there twice, once in a comment. */
  original(quote: string): string | null;
}

/** What a note's paragraphs become when they are sent. */
export function sentIn(doc: string): (p: Paragraph) => Sent {
  const seen = hiddenIn(doc);
  const shown = withoutComments(doc, seen);
  const all = paragraphs(doc);
  const lookAt = (p: Paragraph) => {
    let text = '';
    const places: number[] = [];
    let isAfterHole = false;
    for (let i = p.from; i < p.to; i++) {
      const c = shown[i] ?? '';
      if (c === HOLE) isAfterHole = true;
      // "one %%note%% two" has a blank on each side of the comment.
      else if (!(isAfterHole && /\s/.test(c) && /^$|\s$/.test(text))) {
        text += c;
        places.push(i);
        isAfterHole = false;
      }
    }
    return { text: /[\p{L}\p{N}]/u.test(text) ? text : '', places };
  };
  return (p) => {
    const { text, places } = lookAt(p);
    let before = '';
    for (const q of all.filter((x) => x.from < p.from).reverse()) if (!before) before = lookAt(q).text.trimEnd();
    return {
      paragraph: text,
      unclear: shown.slice(p.from, p.to).includes(HOLE) ? seen.unclear.find((u) => u.from < p.to && u.to > p.from) ?? null : null,
      before,
      original: (quote) => {
        const at = text.indexOf(quote);
        const raw = doc.slice(places[at], (places[at + quote.length - 1] ?? 0) + 1);
        return at >= 0 && p.text.indexOf(raw) === p.text.lastIndexOf(raw) ? raw : null;
      },
    };
  };
}
