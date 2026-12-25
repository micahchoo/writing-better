import { expect, test } from 'bun:test';
import { BadReply, Changed, Stopped, TextChanged } from '../src/llm';
import { PAUSES, newTally, sweep } from '../src/sweep';
import type { Skip } from '../src/sweep';
import { paragraphNow } from '../src/same-text';

/** `fails` gives an error for a paragraph and how often it was read before; `find` says why one is not read. */
async function go(all: string[], fails: (p: string, before: number) => Error | null = () => null, find: (p: string, looks: number) => Skip | null | string = (p) => p, isPatient = true) {
  const read: string[] = [];
  const pauses: number[] = [];
  const over: number[] = [];
  const looks = new Map<string, number>();
  const tally = newTally();
  let waits = 0;
  const end = await sweep<{ p: string }>(all, {
    find: async (was) => {
      looks.set(was, (looks.get(was) ?? 0) + 1);
      const f = find(was, looks.get(was) ?? 0);
      return f === was ? { p: was } : f as Skip | null;
    },
    read: async ({ p }) => {
      const before = read.filter((x) => x === p).length;
      read.push(p);
      const e = fails(p, before);
      if (e) throw e;
    },
    pause: async (ms) => void pauses.push(ms),
    waitForWriter: async () => waits++ < 5,
    onOver: (n) => void over.push(n),
  }, tally, isPatient).then(() => null, (e: Error) => e);
  return { read, pauses, over, tally, end, waits };
}
const down = new Error('HTTP 500: gone');

test('one failure does not end the run: the paragraph gets one more try after the others', async () => {
  const r = await go(['a', 'b', 'c'], (p, before) => (p === 'a' && !before ? down : null));
  expect(r).toMatchObject({ read: ['a', 'b', 'c', 'a'], pauses: [2000], over: [0, 1, 2, 3], end: null, tally: { read: 3, failed: 0 } });
});

test('it fails twice: it is counted with the reason, and that is all', async () => {
  const r = await go(['a', 'b', 'c'], (p) => (p === 'b' ? down : null));
  expect(r).toMatchObject({ read: ['a', 'b', 'c', 'b'], end: null, tally: { read: 2, failed: 1, reason: down } });
  expect(r.over.at(-1)).toBe(3);
});

test('an answer that cannot be used needs no rest before the next request', async () => {
  expect((await go(['a', 'b'], (_, before) => (before ? null : new BadReply('x')))).pauses).toEqual([]);
});

test('a server that is away is asked again after longer and longer pauses, and then the run ends', async () => {
  const r = await go(['a', 'b', 'c', 'd', 'e', 'f'], () => down);
  expect(r).toMatchObject({ read: ['a', 'b', 'c', 'd'], pauses: PAUSES, end: down });
});

test('failures with a success between them are not in a row', async () => {
  const all = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const r = await go(all, (p, before) => (Number(p.slice(1)) % 2 && !before ? down : null));
  expect([r.end, r.tally.read, new Set(r.pauses).size]).toEqual([null, 12, 1]);
});

test('a stop, other settings and a refusal end it at once', async () => {
  for (const e of [new Stopped(), new Changed('x'), new Error('HTTP 401: no'), new Error('HTTP 403: no'), new Error('HTTP 404: model not found')]) expect(await go(['a', 'b'], () => e)).toMatchObject({ read: ['a'], end: e, pauses: [] });
});

test('what the writer asked for just now fails at once', async () => {
  expect(await go(['a'], () => down, undefined, false)).toMatchObject({ read: ['a'], end: down, pauses: [] });
});

test('a paragraph in which the writer types is looked at again after the others, until the writer pauses; if that takes too long, it is left', async () => {
  expect(await go(['a', 'b'], undefined, (p, n) => (p === 'a' && n === 1 ? 'typing' : p))).toMatchObject({ read: ['b', 'a'], tally: { read: 2, skipped: { typing: 0 } } });
  expect(await go(['a', 'b'], undefined, (p, n) => (p === 'a' && n < 5 ? 'typing' : p))).toMatchObject({ read: ['b', 'a'], waits: 3, tally: { read: 2, skipped: { typing: 0 } } });
  // With nothing else to do it does not give up at once.
  expect(await go(['a'], undefined, (p, n) => (n < 5 ? 'typing' : p))).toMatchObject({ read: ['a'], tally: { read: 1 } });
  expect(await go(['a', 'b'], undefined, (p) => (p === 'a' ? 'typing' : p))).toMatchObject({ read: ['b'], over: [1, 2], waits: 6, tally: { read: 1, skipped: { typing: 1 } } });
});

test('the note is deleted: nothing more is read', async () => {
  expect(await go(['a', 'b', 'c'], undefined, (p) => (p === 'b' ? null : p))).toMatchObject({ read: ['a'], tally: { isDeleted: true } });
});

test('which paragraph is it now: itself, its one edit, or none', () => {
  const A = 'The harbour was quiet that morning and very cold for the men who worked there.';
  const TWIN = 'The harbour was quiet that morning and very cold for the women who sang there.';
  const p = (...all: string[]) => all.map((text) => ({ text }));
  const known = [A, TWIN];
  expect(paragraphNow(p(TWIN, A), A, known)?.text).toBe(A);
  // It was cut. The one like it stood there before, so it is not this one.
  expect(paragraphNow(p(TWIN), A, known)).toBeNull();
  expect(paragraphNow(p(TWIN, `${A} It rained.`), A, known)?.text).toBe(`${A} It rained.`);
  // Two of them could be it.
  expect(paragraphNow(p(`${A} It rained.`, `So. ${A}`), A, known)).toBeNull();
  expect(paragraphNow(p('Something else stands here now, and it has as many words as the other one had.'), A, known)).toBeNull();
});

test('a short paragraph with one word changed is known by its place between two that did not change', () => {
  const [before, short, after] = ['Ada came in first and put the lamp out.', 'The keeper had never seen the sea before noon.', 'Nobody asked why it was so late.'];
  const p = (...all: string[]) => all.map((text) => ({ text }));
  const known = [before, short, after];
  const edited = 'The keeper had rarely seen the sea before noon.';
  expect(paragraphNow(p(before, edited, after), short, known)?.text).toBe(edited);
  expect(paragraphNow(p(edited, after), short, [short, after])?.text).toBe(edited);
  // Another text at its place, a second new one beside it, or a neighbour that went: not certain.
  expect(paragraphNow(p(before, 'A dog slept under the table all day.', after), short, known)).toBeNull();
  expect(paragraphNow(p(before, edited, 'Then it rained.', after), short, known)).toBeNull();
  expect(paragraphNow(p(edited, after), short, known)).toBeNull();
});

test('the text changes between two requests: the paragraph is looked up and read anew, three times at most', async () => {
  expect(await go(['a', 'b'], (p, before) => (p === 'a' && before < 2 ? new TextChanged() : null))).toMatchObject({ read: ['a', 'a', 'a', 'b'], pauses: [], end: null, tally: { read: 2 } });
  expect(await go(['a', 'b'], (p) => (p === 'a' ? new TextChanged() : null), undefined, false)).toMatchObject({ read: ['a', 'a', 'a', 'a', 'b'], end: null, tally: { read: 1, skipped: { typing: 1 } } });
});

test('of two paragraphs with the same words it is the one that stood there: by its neighbours, and else by its place', () => {
  const p = (...all: string[]) => all.map((text, i) => ({ text, i }));
  const at = (all: string[], known: string[], n: number) => paragraphNow(p(...all), 'X', known, n)?.i;
  const known = ['X', 'a', 'X', 'b'];
  expect([0, 2].map((n) => at(known, known, n))).toEqual([0, 2]);
  // Next to each other, first and last.
  expect([0, 1].map((n) => at(['X', 'X', 'a'], ['X', 'X', 'a'], n))).toEqual([0, 1]);
  expect([0, 2].map((n) => at(['X', 'a', 'X'], ['X', 'a', 'X'], n))).toEqual([0, 2]);
  // One was cut, or something came in above.
  expect(at(['a', 'X', 'b'], known, 2)).toBe(1);
  expect(at(['new', 'X', 'a', 'X', 'b'], known, 2)).toBe(3);
  expect(at(['new', 'X', 'a', 'X', 'b'], known, 0)).toBe(1);
});

test('a paragraph that is not there is looked for again at the end', async () => {
  expect(await go(['a', 'b'], undefined, (p, n) => (p === 'a' && n === 1 ? 'gone' : p))).toMatchObject({ read: ['b', 'a'], tally: { read: 2, skipped: { gone: 0 } } });
  expect(await go(['a', 'b'], undefined, (p) => (p === 'a' ? 'gone' : p))).toMatchObject({ read: ['b'], tally: { read: 1, skipped: { gone: 1 } } });
});
