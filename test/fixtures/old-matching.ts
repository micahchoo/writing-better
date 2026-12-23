// How 0.2.0 found a Quote and a paragraph, word for word. The oracle for
// matching.test.ts: `locate.ts` must give these answers, only sooner, except
// where `anchorNow` says otherwise.
import { paragraphs } from '../../src/paragraphs';

const SAME_PARAGRAPH = 0.3;

function all(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

export function oldAnchor(note: { quote: string; paragraph: string }, doc: string): { from: number; to: number } | null {
  const home = doc.indexOf(note.paragraph);
  if (home >= 0) {
    const inside = note.paragraph.indexOf(note.quote);
    if (inside >= 0) return { from: home + inside, to: home + inside + note.quote.length };
  }
  const hits = all(doc, note.quote);
  const [only] = hits;
  return hits.length === 1 && only !== undefined ? { from: only, to: only + note.quote.length } : null;
}

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

export function oldCurrentParagraph(doc: string, was: string): { text: string; from: number } | null {
  const home = doc.indexOf(was);
  if (home >= 0) return { text: was, from: home };
  const before = new Set(wordsOf(was));
  let best: { text: string; from: number } | null = null;
  let bestShare = SAME_PARAGRAPH;
  for (const p of paragraphs(doc)) {
    const now = new Set(wordsOf(p.text));
    let shared = 0;
    for (const w of now) if (before.has(w)) shared++;
    const share = shared / Math.max(before.size, now.size, 1);
    if (share >= bestShare) {
      bestShare = share;
      best = { text: p.text, from: p.from };
    }
  }
  return best;
}

/**
 * The one intended difference in 0.3.0. 0.2.0 gave up on a Quote that occurs
 * more than once. Now, if its paragraph was edited, the rest of that paragraph
 * says where it is now, and the Quote there wins; then one in a piece split
 * off from it.
 */
export function anchorNow(note: { quote: string; paragraph: string }, doc: string): { from: number; to: number } | null {
  const old = oldAnchor(note, doc);
  if (old || !note.quote || doc.includes(note.paragraph)) return old;
  const span = (from: number) => ({ from, to: from + note.quote.length });
  // The paragraph most like its own, by the words that are not the Quote's.
  const places = all(doc, note.quote);
  if (!places.length) return null;
  const quoted = new Set(wordsOf(note.quote));
  const own = new Set(wordsOf(note.paragraph));
  const rest = (text: string) => new Set(wordsOf(text).filter((w) => quoted.size >= own.size || !quoted.has(w)));
  const before = rest(note.paragraph);
  let became: { text: string; from: number } | null = null;
  let best = SAME_PARAGRAPH;
  for (const p of paragraphs(doc)) {
    const now = rest(p.text);
    const share = [...now].filter((w) => before.has(w)).length / Math.max(before.size, now.size, 1);
    if (share >= best) [best, became] = [share, p];
  }
  if (became?.text.includes(note.quote)) return span(became.from + became.text.indexOf(note.quote));
  const blocks = paragraphs(doc);
  const piece = places.find((at) => blocks.some((p) => at >= p.from && at < p.to && note.paragraph.includes(p.text)));
  return piece === undefined ? null : span(piece);
}
