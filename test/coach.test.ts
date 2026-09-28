import { describe, expect, test } from 'bun:test';
import { coachParagraph } from '../src/coach';
import type { CoachPorts } from '../src/coach';
import type { Card } from '../src/cards';
import { buildSpace } from '../src/retrieve';
import type { Message } from '../src/llm';

const PARA = 'I walked to the harbour before dawn. The boats were already out. It was a very important moment for me.';
const card = (id: string): Card => ({ id, level: 'idea', type: 'fault', scope: 'window', genre: ['genre-agnostic'], trigger: `t ${id}`, not_this: '', diagnosis: 'In “{quote}”, x.', moves: [{ kind: 'cut', text: 'Cut it.' }], check: '', symptoms: '' });
const IDS = ['a.one', 'b.two', 'c.three', 'd.four'];
// Card i sits on axis i; a query on axis i ranks Card i first.
const axis = (i: number) => [0, 1, 2, 3].map((j) => (j === i ? 1 : 0.1));
const space = buildSpace(IDS, IDS.map((_, i) => axis(i)), IDS.map((_, i) => axis(i)), null);
const data = { space, cards: new Map(IDS.map((id) => [id, card(id)])), families: [{ id: 'presence', level: 'idea' as const, text: 'x' }] };

const reading = (claims: { severity: 'primary' | 'secondary'; claim: string }[]) => ({
  sayback: 'It walks to a harbour.', job: 'Set the scene.',
  claims: claims.map((c) => ({ level: 'idea', family: 'presence', quote: 'the boats', ...c })),
});
const good = { source: 'b.two', quote: 'It was a very important moment for me.', diagnosis: 'It names importance instead of showing it.', move: 'Cut the sentence and let the boats carry it.', check: '' };
const bad = { ...good, move: 'End with: "The gulls were the only ones who stayed."' };

function fakes(readReply: unknown, noteReplies: unknown[]) {
  const calls: { messages: Message[]; schema: Record<string, unknown> }[] = [];
  const embedded: string[] = [];
  const ports: CoachPorts = {
    chat: async (messages, schema) => {
      calls.push({ messages, schema: schema as Record<string, unknown> });
      return calls.length === 1 ? readReply : noteReplies.shift();
    },
    // Every query points at Card b.two, then c.three, then d.four.
    embed: async (text) => { embedded.push(text); return [0, 1, 0.9, 0.8]; },
  };
  return { ports, calls, embedded };
}
const input = { title: 'Harbour', before: '', paragraph: PARA };

describe('coachParagraph', () => {
  test('a reading with no claims makes no note and keeps the sayback', async () => {
    const { ports, calls } = fakes(reading([]), []);
    const r = await coachParagraph(ports, data, input);
    expect(r.notes).toEqual([]);
    expect(r.sayback).toBe('It walks to a harbour.');
    expect(calls.length).toBe(1);
  });
  test('a secondary claim makes no note', async () => {
    const { ports, calls } = fakes(reading([{ severity: 'secondary', claim: 'minor' }]), []);
    expect((await coachParagraph(ports, data, input)).notes).toEqual([]);
    expect(calls.length).toBe(1);
  });
  test('a primary claim is embedded with the paragraph and offered the top three Cards', async () => {
    const { ports, calls, embedded } = fakes(reading([{ severity: 'primary', claim: 'It tells importance.' }]), [good]);
    const r = await coachParagraph(ports, data, input);
    expect(embedded[0]).toContain(PARA);
    expect(embedded[0]).toContain('It tells importance.');
    const source = ((calls[1]?.schema.properties as Record<string, { enum?: string[] }>).source?.enum ?? []);
    expect(source).toEqual(['b.two', 'c.three', 'd.four', 'own']);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatchObject({ source: 'b.two', quote: good.quote, claim: 'It tells importance.', offered: ['b.two', 'c.three', 'd.four'] });
  });
  test('a note the gate refuses is retried once with the reason, and kept if the retry passes', async () => {
    const { ports, calls } = fakes(reading([{ severity: 'primary', claim: 'c' }]), [bad, good]);
    const r = await coachParagraph(ports, data, input);
    expect(r.notes).toHaveLength(1);
    const retry = calls[2]?.messages ?? [];
    expect(retry.at(-1)?.content).toContain('The gulls were the only ones who stayed.');
    expect(retry.at(-2)?.role).toBe('assistant');
  });
  test('a note refused twice is dropped, with the reason kept', async () => {
    const { ports } = fakes(reading([{ severity: 'primary', claim: 'c' }]), [bad, bad]);
    const r = await coachParagraph(ports, data, input);
    expect(r.notes).toEqual([]);
    expect(r.dropped[0]?.reason).toContain('writes a sentence for the writer');
  });
  test('two primaries make two notes, one call each', async () => {
    const { ports, calls } = fakes(reading([{ severity: 'primary', claim: 'one' }, { severity: 'primary', claim: 'two' }]), [good, { ...good, quote: 'The boats were already out.' }]);
    const r = await coachParagraph(ports, data, input);
    expect(r.notes.map((n) => n.claim)).toEqual(['one', 'two']);
    expect(calls.length).toBe(3);
  });
  test('it reports each stage before doing it', async () => {
    const { ports } = fakes(reading([{ severity: 'primary', claim: 'c' }]), [good]);
    const stages: string[] = [];
    await coachParagraph(ports, data, input, { onStage: (s) => stages.push(s) });
    expect(stages).toEqual(['reading', 'finding cards', 'writing note']);
  });
  test('a stop requested during a call takes effect before the next one', async () => {
    const { ports, calls } = fakes(reading([{ severity: 'primary', claim: 'one' }, { severity: 'primary', claim: 'two' }]), [good, good]);
    const stop = new AbortController();
    const chat = ports.chat;
    ports.chat = async (...a) => { const r = await chat(...a); stop.abort(); return r; };
    await expect(coachParagraph(ports, data, input, { signal: stop.signal })).rejects.toThrow('Stopped');
    expect(calls.length).toBe(1);
  });
});
