// Which Cards fit what a reader noticed in a paragraph (ADR 0003, step 2),
// found by counting. Three things speak for a Card:
//
//   the page   what the paragraph itself shows of the Card's problem (signals.ts)
//   the claim  the reader's words, matched with the words readers use for that
//              problem (data/cues.json); the paragraph's own words count a little
//   the family the reader chose, if the Card is in it
//
// Until 0.4.0 an embedding model of 244 MB did this. The weights were set on
// 170 invented paragraphs; ledgers/fifty/writing-better/0.5.0.md has the
// comparison. No import from "obsidian".

import { cardText } from './cards';
import type { Card } from './cards';
import { signalsIn } from './signals';

export interface Noticed {
  paragraph: string;
  claim: string;
  family: string;
}

/** Every Card id, best first. */
export type Finder = (noticed: Noticed) => string[];

const CLAIM = 0.8;
const WORDS = 0.3;
const FAMILY = 0.15;

const STOP = new Set('a an the and or but of to in on at for with by from as is are was were be been it its this that these those he she they his her their i you we me my your our not no so if than then there which who what when where how into out up about over after before one two has have had do does did can could would will may might must should only also just more most some any such own same other every each all both either neither nor while because without within'.split(' '));
const ENDINGS = ['ization', 'isation', 'ations', 'ation', 'ingly', 'edly', 'ness', 'ments', 'ment', 'ions', 'ion', 'ings', 'ing', 'ies', 'ied', 'ers', 'er', 'est', 'ed', 'es', 'ly', 'al', 's', 'e', 'y'];

function stem(w: string): string {
  const end = ENDINGS.find((e) => w.endsWith(e) && w.length - e.length >= 3);
  return end ? w.slice(0, -end.length) : w;
}
const terms = (text: string) => (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);

/** BM25 over a few short texts: how well each one matches a query. */
function wordIndex(texts: string[]): (query: string) => number[] {
  const docs = texts.map(terms);
  const mean = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const uses = new Map<string, Map<number, number>>();
  for (const [i, doc] of docs.entries()) for (const t of doc) {
    const at = uses.get(t) ?? new Map<number, number>();
    uses.set(t, at.set(i, (at.get(i) ?? 0) + 1));
  }
  return (query) => {
    const score = docs.map(() => 0);
    for (const t of new Set(terms(query))) {
      const at = uses.get(t);
      if (!at) continue;
      const rare = Math.log(1 + (docs.length - at.size + 0.5) / (at.size + 0.5));
      for (const [i, n] of at) score[i] = (score[i] ?? 0) + (rare * n * 2.2) / (n + 1.2 * (0.5 + (0.5 * (docs[i]?.length ?? 0)) / mean));
    }
    return score;
  };
}

export function cardFinder(cards: Card[], cues: Record<string, string>): Finder {
  const ids = cards.map((c) => c.id);
  const match = wordIndex(cards.map((c) => `${cardText(c)} ${cues[c.id] ?? ''}`));
  // A Card in common words matches everything a little. Divide by how well it matches what is said of the others.
  const usual = ids.map(() => 0);
  for (const [k, id] of ids.entries()) for (const [i, s] of match(cues[id] ?? '').entries()) if (i !== k) usual[i] = (usual[i] ?? 0) + s / ids.length;
  const middle = usual.reduce((a, b) => a + b, 0) / ids.length;
  /** 1 for the best match, in proportion for the others. */
  const matched = (text: string) => {
    const s = match(text).map((v, i) => v / ((usual[i] ?? 0) + middle || 1));
    const best = Math.max(...s) || 1;
    return s.map((v) => v / best);
  };
  return ({ paragraph, claim, family }) => {
    const page = signalsIn(paragraph, ids);
    const byClaim = matched(claim);
    const byWords = matched(paragraph);
    const score = ids.map((id, i) => {
      const shown = page[i] ?? 0;
      // A page without speech or verse cannot need the Cards about them.
      if (shown < 0) return -1;
      return shown + CLAIM * (byClaim[i] ?? 0) + WORDS * (byWords[i] ?? 0) + (id.startsWith(`${family}.`) ? FAMILY : 0);
    });
    return ids.map((id, i) => ({ id, score: score[i] ?? 0 })).sort((a, b) => b.score - a.score).map((r) => r.id);
  };
}
