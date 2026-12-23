// The Card, as the Writing Better bank writes it (bank/cards/*.json), plus
// `symptoms`, which only retrieval reads. See CONTEXT.md in the bank.

export type Level = 'idea' | 'structure' | 'line';

export interface Move {
  kind: string;
  text: string;
}

export interface Card {
  id: string;
  level: Level;
  type: 'fault' | 'opportunity';
  scope: 'window' | 'scene' | 'draft';
  genre: string[];
  trigger: string;
  not_this: string;
  /** Holds `{quote}` exactly once. */
  diagnosis: string;
  moves: Move[];
  check: string;
  symptoms: string;
}

export interface Family {
  id: string;
  level: Level;
  text: string;
}

/** What of the Card a reader's claim is matched with, beside data/cues.json. */
export function cardText(c: Pick<Card, 'trigger' | 'symptoms'>): string {
  return `${c.trigger} ${c.symptoms}`;
}

/** A Card as the note-writer reads it. */
export function cardForPrompt(c: Card): string {
  const diagnosis = c.diagnosis.replace('{quote}', '“…”').replace('{count}', 'many');
  return `[${c.id}] When it applies: ${c.trigger} Problem: ${diagnosis} Try: ${c.moves.map((m) => m.text).join(' / ')}${c.not_this ? ` Not when: ${c.not_this}` : ''}`;
}
