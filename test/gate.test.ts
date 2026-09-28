import { describe, expect, test } from 'bun:test';
import { gate } from '../src/gate';

const P = 'I walked to the harbour before dawn. The boats were already out, and the gulls followed them. It was a very important moment for me.';
const note = (move: string, quote = 'It was a very important moment for me.') => ({ source: 'own', quote, diagnosis: 'd', move });

describe('the Quote', () => {
  test('passes when it occurs exactly once', () => {
    expect(gate(note('Cut the sentence and let the boats carry it.'), P)).toEqual({ ok: true });
  });
  test('fails when it is not in the paragraph', () => {
    expect(gate(note('Cut it.', 'a very important moment in my life'), P).ok).toBe(false);
  });
  test('fails when it occurs twice', () => {
    const twice = 'The boats left. The boats left. Then nothing.';
    expect(gate(note('Cut one.', 'The boats left.'), twice).ok).toBe(false);
  });
  test('fails when empty', () => {
    expect(gate(note('Cut it.', '  '), P).ok).toBe(false);
  });
});

describe('the Move never writes the writer’s prose', () => {
  test('pointing at the writer’s own words is allowed', () => {
    expect(gate(note('Replace "a very important moment" with what you saw at the harbour.'), P)).toEqual({ ok: true });
  });
  test('a quoted invented sentence of four or more words is refused', () => {
    expect(gate(note('Try ending on the boats: "The gulls were the only ones who stayed."'), P).ok).toBe(false);
  });
  test('curly quotes count as quotes', () => {
    expect(gate(note('End with “The gulls stayed behind with me.”'), P).ok).toBe(false);
  });
  test('a short quoted label of under four words is allowed', () => {
    expect(gate(note('Name the feeling instead of calling it "important".'), P)).toEqual({ ok: true });
  });
  test('an example sentence after "e.g." is refused however short', () => {
    expect(gate(note('Show one detail, e.g. "cold hands".'), P).ok).toBe(false);
  });
  test('"for example" and "such as" are refused the same way', () => {
    expect(gate(note('Add one detail, for example: "my hands were cold".'), P).ok).toBe(false);
    expect(gate(note('Use a sense, such as "salt on the air".'), P).ok).toBe(false);
  });
  test('"replace it with" followed by quoted text is refused', () => {
    expect(gate(note('Replace it with "dawn".'), P).ok).toBe(false);
    expect(gate(note('Change it to "the harbour woke".'), P).ok).toBe(false);
    expect(gate(note('Rewrite it as "I watched".'), P).ok).toBe(false);
  });
  test('a first-person anecdote is refused when the paragraph has no "I"', () => {
    const third = 'She walked to the harbour before dawn. It was a very important moment for her.';
    expect(gate(note('I once cut a line like this and the page opened up.', 'It was a very important moment for her.'), third).ok).toBe(false);
    expect(gate(note('I remember a draft that did the same.', 'It was a very important moment for her.'), third).ok).toBe(false);
  });
  test('the refusal says why, so the retry can be told', () => {
    const r = gate(note('Try: "The gulls were the only ones who stayed."'), P);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('The gulls were the only ones who stayed.');
  });
});
