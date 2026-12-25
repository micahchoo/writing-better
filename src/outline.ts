// What a reader took from each part of a piece, through a small model whose
// context is shorter than the piece: a few parts to a request, one line and
// the person and tense for each.
//
// It describes and does not judge. A version that named faults of the whole
// was measured and left out: see the ledger of 0.6.0.
//
// No import from "obsidian".

import { BadReply, Stopped, TextChanged } from './llm';
import type { Chat, Message } from './llm';
import { wordsOf } from './locate';
import { hash } from './merge';
import { costOf, countWords, holdsPhrase } from './piece';
import type { Piece, Unit } from './piece';
import { partsRequest } from './piece-prompts';

export interface OutlinePorts {
  chat: Chat;
  /** Asked when a request goes: does each of these parts stand in the text as it did? */
  stands?: (units: Unit[]) => Promise<boolean>;
  /** From 0 up to 1. */
  random: () => number;
}

/** What was understood of one part. */
export interface Heard {
  says: string;
  person: string;
  tense: string;
}

export interface OutlineControl {
  signal?: AbortSignal;
  /** Before each request: how many are done, and how many there may be in all. */
  onStep?: (done: number, total: number) => void;
  /** Parts that were read before, by `heardKey`. The reading adds to it, so that a new start after a stop goes on from there. */
  known?: Map<string, Heard>;
}

/** The server did not give the model the whole request, or the model cannot show that it did. */
export class NotWhole extends Error {
  constructor() {
    super('the model could not show that it got the whole text');
  }
}

/**
 * A server's context can be as short as 4096 tokens, for the request and the
 * reply together. These sizes stay well below that, also if a text has a third
 * more tokens than `costOf` thinks.
 */
const ASK_COST = 1300;
const ASK_PARTS = 12;
const REPLY_TOKENS = 1100;

/** The model got all of the text, and had nothing usable to say of most of it. */
export class NoReading extends Error {
  constructor() {
    super('the model gave no usable line for most parts');
  }
}

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const DIGITS = '23456789';

export const heardKey = (unit: Unit): string => hash(unit.text);
const costIn = (unit: Unit) => costOf([...unit.before, unit.text].join('\n'));

/** What one request says, and which part each of its labels names. */
interface Ask {
  code: string;
  labels: Map<string, number>;
  messages: Message[];
  schema: object;
}

function ask(random: () => number, title: string, units: Unit[], now: number[]): Ask {
  const pick = (from: string) => from[Math.floor(random() * from.length)] ?? '';
  const labels = new Map<string, number>();
  for (const u of now) {
    let label = '';
    do label = pick(LETTERS) + pick(DIGITS); while (labels.has(label));
    labels.set(label, u);
  }
  const code = pick(LETTERS) + pick(LETTERS) + pick(DIGITS) + pick(DIGITS);
  const shown = [...labels].map(([label, u]) => ({ label, text: units[u]?.text ?? '', before: units[u]?.before ?? [] }));
  return { code, labels, ...partsRequest(code, title, shown) };
}

/** The parts of each request that a piece will take, if each answer can be used. */
function sharesOf({ units }: Piece, known?: Map<string, Heard>): number[][] {
  const cost = units.map(costIn);
  const shares: number[][] = [];
  for (let left = units.flatMap((u, i) => (known?.has(heardKey(u)) ? [] : [i])); left.length; left = left.slice(shares.at(-1)?.length)) shares.push(take(left, cost, ASK_COST, ASK_PARTS));
  return shares;
}

export const requestsFor = (piece: Piece, known?: Map<string, Heard>): number => sharesOf(piece, known).length;

/** All the text that a reading sends, one entry for each request, for the person to see before. The codes and labels are drawn by lot again when it goes. */
export const requestsOf = (random: () => number, title: string, piece: Piece, known?: Map<string, Heard>): string[] =>
  sharesOf(piece, known).map((share) => ask(random, title, piece.units, share).messages.map((m) => m.content).join('\n\n'));

/** The first of `units` that fit in one request, and at least one. */
function take(units: number[], cost: number[], most: number, count: number): number[] {
  let sum = 0;
  const end = units.findIndex((u, i) => (sum += cost[u] ?? 0) > most && i > 0);
  return units.slice(0, Math.min(end < 0 ? units.length : end, count));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textIn = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const listIn = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
const bare = (label: unknown) => (typeof label === 'string' ? label.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase() : '');

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Do two parts say much the same, as a chorus does that comes back? Then they can have the same line. */
function areAlike(a: Unit, b: Unit): boolean {
  const [one, two] = [new Set(wordsOf(a.text)), new Set(wordsOf(b.text))];
  return [...one].filter((w) => two.has(w)).length >= Math.max(one.size, two.size) * 0.95;
}

const TENS = ['', 'ten', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
/** The model writes 13 where the writer wrote "thirteen". A large number in words is not read, only that there is one. */
function holdsSpelled(text: string, digits: string): boolean {
  const n = Number(digits.replace(/,/g, ''));
  if (n >= 100) return /\b(?:hundred|thousand|million)\b/i.test(text);
  return n >= 10 && holdsPhrase(text, n < 20 ? TEENS[n - 10] ?? '' : TENS[Math.floor(n / 10)] ?? '');
}

/**
 * A name or a number in `said` that is nowhere in the text. A model that
 * makes one up has not read. Where most nouns have a capital, as in German, a
 * capital proves nothing, and only numbers are compared.
 */
export function inventedIn(said: string, text: string): string | null {
  const inner = text.match(/(?<=[\p{Ll},;] )[\p{L}]+/gu) ?? [];
  const hasNouns = inner.filter((w) => /^\p{Lu}/u.test(w)).length > inner.length * 0.12;
  const names = hasNouns ? [] : said.match(/(?<=[\p{L}\p{N},;:] )\p{Lu}\p{L}{2,}/gu) ?? [];
  const numbers = said.match(/\d[\d.,:]*\d|\d{2,}/g) ?? [];
  return names.find((w) => !holdsPhrase(text, w)) ?? numbers.find((w) => !holdsPhrase(text, w) && !holdsSpelled(text, w)) ?? null;
}

/** One entry for each part; null where the model gave nothing after three requests. */
export async function outlineOf(ports: OutlinePorts, title: string, piece: Piece, { signal, onStep, known = new Map() }: OutlineControl = {}): Promise<(Heard | null)[]> {
  const { units } = piece;
  const cost = units.map(costIn);
  const all = [title, ...units.flatMap((u) => [...u.before, u.text])].join('\n');
  const heard = units.map((u) => known.get(heardKey(u)) ?? null);
  const tries = units.map(() => 0);
  let done = 0;
  let limit = ASK_COST;
  let most = ASK_PARTS;
  for (;;) {
    const left = units.map((_, i) => i).filter((i) => !heard[i] && (tries[i] ?? 0) < 3);
    if (!left.length) break;
    if (signal?.aborted) throw new Stopped();
    const now = take(left, cost, limit, most);
    onStep?.(done, done + Math.ceil(left.length / now.length));

    const { code, labels, messages, schema } = ask(ports.random, title, units, now);
    const answer = await ports.chat(async () => {
      if (await ports.stands?.(now.flatMap((i) => units[i] ?? [])) === false) throw new TextChanged();
      return { messages, schema, maxTokens: REPLY_TOKENS };
    }).catch((e: unknown) => {
      if (e instanceof BadReply) return null;
      throw e;
    });
    done++;
    if (signal?.aborted) throw new Stopped();

    if (!isObject(answer) || bare(answer.code) !== code) {
      const [one = 0] = now;
      if (now.length === 1) {
        tries[one] = (tries[one] ?? 0) + 1;
        if ((tries[one] ?? 0) > 1) throw new NotWhole();
      }
      limit = now.reduce((sum, i) => sum + (cost[i] ?? 0), 0) / 2;
      most = Math.ceil(now.length / 2);
      continue;
    }
    for (const i of now) tries[i] = (tries[i] ?? 0) + 1;
    for (const entry of listIn(answer.parts)) {
      const u = labels.get(bare(entry.label));
      const unit = u === undefined ? undefined : units[u];
      const says = textIn(entry.says);
      if (u === undefined || !unit || heard[u] || !says || inventedIn(says, all) !== null) continue;
      // "..." says nothing. A line that already stands at two parts with other words was not made from this one.
      if (countWords(says) < 2 || units.filter((o, k) => isSame(heard[k]?.says ?? '', says) && !areAlike(o, unit)).length > 1) continue;
      const one = { says: says.slice(0, 160), person: textIn(entry.person), tense: textIn(entry.tense) };
      heard[u] = one;
      known.set(heardKey(unit), one);
    }
  }
  if (heard.filter((h) => !h).length * 4 > units.length) {
    // The two that stand there have no better ground than the ones that were refused.
    for (const [i, u] of units.entries()) if (units.some((o, k) => heard[k] && heard[i] && isSame(heard[k].says, heard[i].says) && !areAlike(o, u))) known.delete(heardKey(u));
    throw new NoReading();
  }
  return heard;
}

export interface Change {
  /** The first part after it. */
  part: number;
  key: 'tense' | 'person';
  before: string;
  after: string;
}

/**
 * Where the narration goes over to another tense, or another person, for
 * good, after it had one from the beginning. A look back, or one odd part, is
 * not such a change.
 */
export function changeIn(heard: ({ person?: string; tense?: string } | null)[]): Change | null {
  for (const key of ['tense', 'person'] as const) {
    const said = heard.map((h, i) => ({ i, is: h?.[key] ?? '' })).filter((x) => x.is !== '' && x.is !== 'mixed' && x.is !== 'none');
    for (let at = 2; at <= said.length - 2; at++) {
      const [before, after] = [said[at - 1], said[at]];
      if (!before || !after || before.is === after.is) continue;
      const isClean = said.slice(0, at).every((x) => x.is === before.is) && said.slice(at).every((x) => x.is === after.is);
      if (isClean && at >= said.length / 5 && said.length - at >= said.length / 5) return { part: after.i, key, before: before.is, after: after.is };
    }
  }
  return null;
}
