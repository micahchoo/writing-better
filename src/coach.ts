// One paragraph through ADR 0003: read, find Cards, write, gate.
//
// The model is a port, so this runs under a test with no server. No import from "obsidian".

import { asidesOf } from './asides';
import type { Aside } from './asides';
import { cardForPrompt } from './cards';
import type { Card, Family, Level } from './cards';
import type { Finder } from './finder';
import { gate } from './gate';
import type { DraftNote } from './gate';
import { BadReply, Changed, Stopped, TextChanged } from './llm';
import type { Chat, Message } from './llm';
import { CHECK_TOKENS, cardsRequest, hitsIn, kindOfCard } from './own-cards';
import type { CardPlace, OwnCard } from './own-cards';
import { NOTE_SYSTEM, noteSchema, noteUser, readSchema, readSystem, readUser, retryUser } from './prompts';

export interface CoachPorts {
  chat: Chat;
}

export interface CoachData {
  find: Finder;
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
  /** The other places of the paragraph that one card of the writer is about. Absent when there is one place. */
  also?: CardPlace[];
}

export interface Coached {
  sayback: string;
  job: string;
  notes: CoachNote[];
  /** Primary claims whose note the gate refused twice. */
  dropped: { claim: string; reason: string }[];
  /** What else the reader noticed: the secondary claims, and those of `dropped`. */
  asides: Aside[];
  /** How many more there were that cannot be shown. */
  unshown: number;
  /** Notes from the writer's own cards. */
  fromCards: CoachNote[];
  /** Places for these cards whose words are not in the paragraph, and whose words are there more than once. */
  lostCards: number;
  twiceCards: number;
  /** The cards that it was checked against. */
  checked: OwnCard[];
  /** Why the paragraph was not checked against the cards; null when it was, or when there are none. */
  cardsTrouble: Error | null;
}

export type Stage = 'reading' | 'writing note' | 'checking cards';

export interface RunControl {
  /** Called before each stage starts. */
  onStage?: (stage: Stage) => void;
  /** After it, no call starts. The port ends the one under way. */
  signal?: AbortSignal;
}

/** How many Cards the note-writer sees. Three won the note-quality test. */
export const OFFERED = 3;
const READ_TOKENS = 1200;
const NOTE_TOKENS = 600;

function asReading(v: unknown): Reading {
  const r = v as Partial<Reading> | null;
  if (!r || typeof r.sayback !== 'string' || !Array.isArray(r.claims)) throw new BadReply('the reading came back in the wrong shape');
  return { sayback: r.sayback, job: typeof r.job === 'string' ? r.job : '', claims: r.claims };
}

function asDraft(v: unknown): DraftNote & { check: string } {
  const n = v as Partial<DraftNote> | null;
  if (!n || typeof n.quote !== 'string' || typeof n.move !== 'string' || typeof n.diagnosis !== 'string' || typeof n.source !== 'string') {
    throw new BadReply('the note came back in the wrong shape');
  }
  return { source: n.source, quote: n.quote, diagnosis: n.diagnosis, move: n.move, check: typeof n.check === 'string' ? n.check : '' };
}

/** The cards were stopped before they went. */
class NoCards extends Error {}

export interface CoachInput {
  title: string;
  before: string;
  paragraph: string;
  /** The same words where the paragraph stands, if they are there once. */
  original?: (quote: string) => string | null;
  /** What stands around the paragraph when a request goes, and if the request has it in it. Throws `TextChanged` if the paragraph is not what it was. */
  now?: (isSent: boolean) => Promise<{ title: string; before: string }>;
  /** The writer's own, read just before they go: the writer can stop them, or change them, while the coach reads. */
  cards?: () => Promise<OwnCard[]>;
}

export async function coachParagraph(
  ports: CoachPorts,
  data: CoachData,
  input: CoachInput,
  control: RunControl = {},
): Promise<Coached> {
  const step = (stage: Stage) => {
    if (control.signal?.aborted) throw new Stopped();
    control.onStage?.(stage);
  };
  const around = async (isSent = true) => await input.now?.(isSent) ?? input;
  step('reading');
  const reading = asReading(await ports.chat(async () => {
    const { title, before } = await around();
    return {
      messages: [{ role: 'system', content: readSystem(data.families) }, { role: 'user', content: readUser(title, before, input.paragraph) }],
      schema: readSchema(data.families),
      maxTokens: READ_TOKENS,
    };
  }));
  const out: Coached = { sayback: reading.sayback, job: reading.job, notes: [], dropped: [], asides: [], unshown: 0, fromCards: [], lostCards: 0, twiceCards: 0, checked: [], cardsTrouble: null };
  const left = reading.claims.filter((c) => c.severity !== 'primary');

  for (const claim of reading.claims.filter((c) => c.severity === 'primary')) {
    const offered = data.find({ paragraph: input.paragraph, claim: claim.claim, family: claim.family }).slice(0, OFFERED);
    const shown = offered.map((id) => data.cards.get(id)).filter((c): c is Card => c !== undefined).map(cardForPrompt);
    const messages: Message[] = [{ role: 'system', content: NOTE_SYSTEM }, { role: 'user', content: noteUser(claim.claim, shown, input.paragraph) }];
    const schema = noteSchema(offered);

    let reason = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      step('writing note');
      const raw = await ports.chat(async () => {
        await around(false);
        return { messages, schema, maxTokens: NOTE_TOKENS };
      });
      const draft = asDraft(raw);
      const passed = gate(draft, input.paragraph);
      const quote = !passed.ok || !input.original ? draft.quote : input.original(draft.quote);
      const verdict = quote === null ? { ok: false as const, reason: `The quote "${draft.quote}" does not point at one place. Quote other words.` } : passed;
      if (verdict.ok && quote !== null) {
        out.notes.push({ ...draft, quote, claim: claim.claim, family: claim.family, level: claim.level, offered });
        reason = '';
        break;
      }
      reason = verdict.ok ? '' : verdict.reason;
      messages.push({ role: 'assistant', content: JSON.stringify(raw) }, { role: 'user', content: retryUser(reason) });
    }
    if (!reason) continue;
    out.dropped.push({ claim: claim.claim, reason });
    left.push(claim);
  }
  let cards = await input.cards?.() ?? [];
  if (cards.length) {
    step('checking cards');
    try {
      const answer = await ports.chat(async () => {
        const { title, before } = await around();
        cards = await input.cards?.() ?? [];
        if (!cards.length) throw new NoCards();
        return { ...cardsRequest(cards, { title, before, paragraph: input.paragraph }), maxTokens: CHECK_TOKENS };
      });
      const { hits, lost, twice } = hitsIn(answer, cards, input.paragraph, input.original);
      out.fromCards = hits.map(({ card, quote, why, also }) => ({ source: 'own', quote, diagnosis: why, move: card.text || card.name, check: '', claim: why || card.name, family: kindOfCard(card), level: 'line', offered: [], ...(also.length ? { also } : {}) }));
      out.lostCards = lost;
      out.twiceCards = twice;
      out.checked = cards;
    } catch (e) {
      // What the coach has already said of this paragraph is worth keeping.
      if (e instanceof Stopped || e instanceof Changed || e instanceof TextChanged || control.signal?.aborted) throw e;
      if (!(e instanceof NoCards)) out.cardsTrouble = e instanceof Error ? e : new Error(String(e));
    }
  }
  return { ...out, ...asidesOf(left, input.paragraph, input.original) };
}
