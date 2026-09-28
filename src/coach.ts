// One paragraph through ADR 0003: read, retrieve, write, gate.
//
// The model and the embedder are ports, so this runs under a test with no
// server and no worker. No import from "obsidian".

import { QUERY_PREFIX, cardForPrompt } from './cards';
import type { Card, Family, Level } from './cards';
import { gate } from './gate';
import type { DraftNote } from './gate';
import type { Message } from './llm';
import { NOTE_SYSTEM, noteSchema, noteUser, readSchema, readSystem, readUser, retryUser } from './prompts';
import { rankCards } from './retrieve';
import type { Space } from './retrieve';

export interface CoachPorts {
  chat(messages: Message[], schema: object, maxTokens: number): Promise<unknown>;
  /** The raw embedding of one text, prefix included. */
  embed(text: string): Promise<number[]>;
}

export interface CoachData {
  space: Space;
  cards: Map<string, Card>;
  families: Family[];
}

export interface Claim {
  level: Level;
  family: string;
  severity: 'primary' | 'secondary';
  claim: string;
  quote: string;
}

export interface Reading {
  sayback: string;
  job: string;
  claims: Claim[];
}

export interface CoachNote extends DraftNote {
  check: string;
  /** The reader's claim this note answers. */
  claim: string;
  family: string;
  level: Level;
  /** The Cards the note-writer was shown, best first. */
  offered: string[];
}

export interface Coached {
  sayback: string;
  job: string;
  notes: CoachNote[];
  /** Primary claims whose note the gate refused twice. */
  dropped: { claim: string; reason: string }[];
}

export type Stage = 'reading' | 'finding cards' | 'writing note';

export interface RunControl {
  /** Called before each stage starts. */
  onStage?: (stage: Stage) => void;
  /** Checked between calls: a call in flight finishes, the next one never starts. */
  signal?: AbortSignal;
}

/** The error a stop raises, so the caller can tell it from a failure. */
export class Stopped extends Error {
  constructor() {
    super('Stopped');
  }
}

/** How many Cards the note-writer sees. Three won the note-quality test. */
export const OFFERED = 3;
const READ_TOKENS = 1200;
const NOTE_TOKENS = 600;

function asReading(v: unknown): Reading {
  const r = v as Partial<Reading> | null;
  if (!r || typeof r.sayback !== 'string' || !Array.isArray(r.claims)) throw new Error('the reading came back in the wrong shape');
  return { sayback: r.sayback, job: typeof r.job === 'string' ? r.job : '', claims: r.claims };
}

function asDraft(v: unknown): DraftNote & { check: string } {
  const n = v as Partial<DraftNote> | null;
  if (!n || typeof n.quote !== 'string' || typeof n.move !== 'string' || typeof n.diagnosis !== 'string' || typeof n.source !== 'string') {
    throw new Error('the note came back in the wrong shape');
  }
  return { source: n.source, quote: n.quote, diagnosis: n.diagnosis, move: n.move, check: typeof n.check === 'string' ? n.check : '' };
}

export async function coachParagraph(
  ports: CoachPorts,
  data: CoachData,
  input: { title: string; before: string; paragraph: string },
  control: RunControl = {},
): Promise<Coached> {
  const step = (stage: Stage) => {
    if (control.signal?.aborted) throw new Stopped();
    control.onStage?.(stage);
  };
  step('reading');
  const reading = asReading(await ports.chat(
    [{ role: 'system', content: readSystem(data.families) }, { role: 'user', content: readUser(input.title, input.before, input.paragraph) }],
    readSchema(data.families),
    READ_TOKENS,
  ));
  const out: Coached = { sayback: reading.sayback, job: reading.job, notes: [], dropped: [] };

  for (const claim of reading.claims.filter((c) => c.severity === 'primary')) {
    step('finding cards');
    const vector = await ports.embed(`${QUERY_PREFIX}${input.paragraph} ${claim.claim}`);
    const offered = rankCards(data.space, vector).slice(0, OFFERED);
    const shown = offered.map((id) => data.cards.get(id)).filter((c): c is Card => c !== undefined).map(cardForPrompt);
    const messages: Message[] = [{ role: 'system', content: NOTE_SYSTEM }, { role: 'user', content: noteUser(claim.claim, shown, input.paragraph) }];
    const schema = noteSchema(offered);

    let reason = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      step('writing note');
      const raw = await ports.chat(messages, schema, NOTE_TOKENS);
      const draft = asDraft(raw);
      const verdict = gate(draft, input.paragraph);
      if (verdict.ok) {
        out.notes.push({ ...draft, claim: claim.claim, family: claim.family, level: claim.level, offered });
        reason = '';
        break;
      }
      reason = verdict.reason;
      messages.push({ role: 'assistant', content: JSON.stringify(raw) }, { role: 'user', content: retryUser(reason) });
    }
    if (reason) out.dropped.push({ claim: claim.claim, reason });
  }
  return out;
}
