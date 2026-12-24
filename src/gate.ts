// The gate (ADR 0003): code, not the model, decides whether a note is shown.
//
// A note passes only if its Quote occurs exactly once in the paragraph, and
// its Move points at the writer's words without handing them replacement
// prose. These are syntactic checks. They cannot prove a Move is good; they
// stop the two failures the probes found: "e.g." replacement sentences and an
// invented personal anecdote.
//
// No import from "obsidian".

export interface DraftNote {
  /** The Card it drew on, or "own". */
  source: string;
  quote: string;
  diagnosis: string;
  move: string;
  check?: string;
}

export type Verdict = { ok: true } | { ok: false; reason: string };

const QUOTED = /["“”]([^"“”]+)["“”]/g;
const EXAMPLE = /\b(?:e\.g\.|for example|such as)[\s:,]*["“]/i;
const REPLACEMENT = /\b(?:change it to|rewrite it as|replace it with)[\s:,]*["“]/i;
const ANECDOTE = /\bI (?:once|remember|recall|used to)\b/;
const FIRST_PERSON = /\bI\b/;

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Every occurrence of `needle` in `hay`, counting overlaps. */
function occurrences(hay: string, needle: string): number {
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n++;
  return n;
}

/** Why these words of the model hand the writer a text to use; null if they do not. What stands in `own` is no text of the model. */
export function writesForWriter(move: string, own: string): string | null {
  if (EXAMPLE.test(move)) return 'The move gives an example sentence. Name the edit; do not write the words for the writer.';
  if (REPLACEMENT.test(move)) return 'The move gives replacement text. Name the edit; do not write the words for the writer.';
  const known = squash(own);
  for (const [, inside = ''] of move.matchAll(QUOTED)) {
    if (words(inside) >= 4 && !known.includes(squash(inside))) return `The move writes a sentence for the writer: "${inside}". Point at their words instead.`;
  }
  return null;
}

export function gate(note: DraftNote, paragraph: string): Verdict {
  const quote = note.quote;
  if (!quote.trim()) return { ok: false, reason: 'The quote is empty. Copy the exact words from the paragraph.' };
  const seen = occurrences(paragraph, quote);
  if (seen === 0) return { ok: false, reason: `The quote "${quote}" is not in the paragraph. Copy the words character for character.` };
  if (seen > 1) return { ok: false, reason: `The quote "${quote}" occurs ${seen} times. Quote enough words to point at one place.` };

  const move = note.move;
  const written = writesForWriter(move, paragraph);
  if (written) return { ok: false, reason: written };
  if (ANECDOTE.test(move) && !FIRST_PERSON.test(paragraph)) {
    return { ok: false, reason: 'The move tells a story of your own. Speak about this paragraph only.' };
  }
  return { ok: true };
}
