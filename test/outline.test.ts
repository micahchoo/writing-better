import { describe, expect, test } from 'bun:test';
import { BadReply, Stopped } from '../src/llm';
import { pieceOf } from '../src/piece';
import { NoReading, NotWhole, changeIn, inventedIn, outlineOf, requestsFor, requestsOf } from '../src/outline';
import type { Heard, OutlinePorts } from '../src/outline';

const THINGS = ['anchor', 'basket', 'candle', 'drawer', 'engine', 'feather', 'garden', 'hammer', 'island', 'jacket', 'kettle', 'ladder', 'mirror', 'needle', 'orchard', 'pillow', 'quarry', 'ribbon', 'saddle', 'tunnel'];
const part = (i: number) => `The ${THINGS[i % 20]} number ${i + 100} stood by the door. ${'It was old and nobody had asked about it for a very long time, not even once. '.repeat(4)}`.trim();
const DOC = Array.from({ length: 20 }, (_, i) => part(i)).join('\n\n');

interface Answer { parts: { label: string; says: string; person: string; tense: string }[]; code: string }
/**
 * A server with a context of `size` characters. Like Ollama it cuts the
 * beginning off a longer request and says nothing; the model then answers
 * from what is left, in the right shape. `says` can change an honest answer.
 */
function server(says: (honest: Answer) => unknown = (h) => h, size = Infinity) {
  const log: string[] = [];
  const chat: OutlinePorts['chat'] = async (make) => {
    const { messages } = await make();
    const whole = messages.map((m) => m.content).join('\n');
    const text = whole.length > size ? whole.slice(-size / 2) : whole;
    log.push(text);
    const labels = [...text.matchAll(/^\[(\w\d)\]/gm)].map((m) => m[1] ?? '');
    return says({
      parts: labels.map((label) => ({ label, says: `Of the ${THINGS.find((t) => new RegExp(`\\[${label}\\] The ${t}`).test(text))}`, person: 'none', tense: 'past' })),
      code: /request is (\w+)/.exec(text)?.[1] ?? 'XX22',
    });
  };
  let seed = 7;
  return { log, ports: { chat, random: () => (seed = (seed * 48271) % 2147483647) / 2147483647 } };
}
const read = (s: ReturnType<typeof server>, doc = DOC, control = {}) => outlineOf(s.ports, 'Things', pieceOf(doc), control);
const says = (heard: (Heard | null)[]) => heard.map((h) => h?.says ?? null);

describe('an outline', () => {
  test('has one line for each part, in the order of the text, in as many requests as was told', async () => {
    const s = server();
    expect(says(await read(s))).toEqual(THINGS.map((t) => `Of the ${t}`));
    expect(s.log.length).toBe(requestsFor(pieceOf(DOC)));
  });
  test('the lines go to their parts by label, also when the model mixes them up', async () => {
    expect(says(await read(server((h) => ({ ...h, parts: [...h.parts].reverse() }))))).toEqual(THINGS.map((t) => `Of the ${t}`));
  });
  test('no request is too long for the shortest usual context, 4096 tokens with the reply', async () => {
    const s = server();
    await read(s, Array.from({ length: 110 }, (_, i) => part(i)).join('\n\n'));
    for (const text of s.log) expect(text.length / 4 + 1100).toBeLessThan(4096);
  });
});

test('what the person can read before is what goes: the same requests, but for the codes that are drawn by lot', async () => {
  const s = server();
  const { chat } = s.ports;
  const went: string[] = [];
  s.ports.chat = async (make) => { const request = await make(); went.push(request.messages.map((x) => x.content).join('\n\n')); return chat(() => request); };
  const doc = `# The house\n\n${DOC}\n\n> a quote\n\nIt %%never%% ended with a long goodbye.`;
  await read(s, doc);
  const plain = (text: string) => text.replace(/^\[\w\d\]/gm, '[]').replace(/request is \w+/, '');
  expect(went.map(plain)).toEqual(requestsOf(() => 0.3 + Math.random() / 2, 'Things', pieceOf(doc)).map(plain));
});

describe('a server that cuts the text says nothing, and is found out', () => {
  test('a little too short: the parts are asked for in smaller pieces, and all are read', async () => {
    expect(says(await read(server(undefined, 5600)))).toEqual(THINGS.map((t) => `Of the ${t}`));
  });
  test('far too short: it is refused', async () => {
    await expect(read(server(undefined, 1000))).rejects.toBeInstanceOf(NotWhole);
  });
  test('the beginning is lost while the model writes: the code at the end is wrong', async () => {
    await expect(read(server((h) => ({ ...h, code: 'BB22' })))).rejects.toBeInstanceOf(NotWhole);
  });
  test('a server that refuses a long request gets shorter ones', async () => {
    const s = server();
    const { chat } = s.ports;
    s.ports.chat = async (make) => {
      const request = await make();
      if (request.messages.map((x) => x.content).join('').length > 5000) throw new BadReply('the request is too long for the server');
      return chat(() => request);
    };
    expect((await read(s)).every((h) => h !== null)).toBe(true);
  });
  test('a server with no usable answer at all ends, and does not go on for ever', async () => {
    await expect(read(server(() => ({ nonsense: true })))).rejects.toBeInstanceOf(NotWhole);
  });
});

describe('a line that cannot be trusted is not shown', () => {
  const only = (from: string, to: string | null) => (h: Answer) => ({ ...h, parts: h.parts.flatMap((p) => (p.says !== from ? [p] : to === null ? [] : [{ ...p, says: to }])) });
  test('a part that the model leaves out is asked for again, and then said to be unread', async () => {
    const s = server(only('Of the ladder', null));
    expect(says(await read(s)).flatMap((h, i) => (h === null ? [i] : []))).toEqual([11]);
    // With the parts that were still to come, and then once alone.
    expect(s.log.length).toBe(requestsFor(pieceOf(DOC)) + 1);
  });
  test('so is one with a name or a number that is not in the piece', async () => {
    for (const lie of ['Then Marguerite takes the ladder', 'The ladder cost 4500 euros']) expect(says(await read(server(only('Of the ladder', lie))))[11]).toBeNull();
  });
  test('a quarter of the parts unread is no outline', async () => {
    await expect(read(server((h) => ({ ...h, parts: h.parts.filter((p) => !/[aeio]\w*$/.test(p.says.slice(-3))) })))).rejects.toBeInstanceOf(NoReading);
  });
  test('one line for all parts, or a line of dots, is no reading, and none of it is remembered', async () => {
    for (const same of ['A boat came home', '...', 'first']) {
      const known = new Map<string, Heard>();
      await expect(read(server((h) => ({ ...h, parts: h.parts.map((p) => ({ ...p, says: same })) })), DOC, { known })).rejects.toBeInstanceOf(NoReading);
      expect(known.size).toBe(0);
    }
  });
  test('dots at one part leave that part unread', async () => {
    expect(says(await read(server(only('Of the ladder', '...'))))[11]).toBeNull();
  });
  test('a chorus that comes back six times can have the same line each time, also with a word changed; the proof that all was read is the code', async () => {
    const english = (last: string) => `Oh carry me over the water, carry me home to the light, the boats are asleep in the harbour, and nobody sails here ${last}. I counted the lamps on the seawall, and one of them told me go home. Sing it again for the tide, sing for the ones who are waiting, and the ones who have gone from my side.`;
    const chinese = (last: string) => `带我渡过这片海水，带我回到有灯的地方，港湾里的小船都已经睡着，${last === 'alone' ? '今天' : '今夜'}再没有人在这里扬帆。我数着堤岸上的一盏盏灯，其中有一盏叫我快些回家。再为潮水唱一遍这首歌，为那些还在等待的人歌唱，也为那些离开我身边的人歌唱。`;
    for (const chorus of [english, chinese]) {
      const doc = Array.from({ length: 6 }, (_, i) => `${part(i)}\n\n${chorus(i === 5 ? 'alone' : 'tonight')}`).join('\n\n');
      const s = server((h) => ({ ...h, parts: h.parts.map((p) => (p.says === 'Of the undefined' ? { ...p, says: 'The singer asks to go home' } : p)) }));
      const heard = says(await read(s, doc));
      expect(heard.filter((l) => l === 'The singer asks to go home').length).toBe(6);
      expect(heard).not.toContain(null);
      expect(s.log.length).toBe(requestsFor(pieceOf(doc)));
    }
  });
  test('two parts can have the same line', async () => {
    expect(says(await read(server(only('Of the ladder', 'Of the kettle')))).filter((l) => l === 'Of the kettle').length).toBe(2);
  });
  test('spelled numbers and German nouns are not invented', () => {
    expect(inventedIn('It cost Ines 13 euros.', 'Then Ines paid thirteen euros.')).toBeNull();
    expect(inventedIn('It cost Ines 14 euros.', 'Then Ines paid thirteen euros.')).toBe('14');
    expect(inventedIn('Sie sah das Schiff und den Hafen', 'Am Morgen ging sie mit dem Hund an die See, und der Wind war kalt.')).toBeNull();
  });
});

test('one change for good is named; a look back and forth, one odd part, or an unread part is not a change', () => {
  const heard = (tenses: string) => [...tenses].map((c) => (c === '-' ? null : { person: 'I', tense: { p: 'past', n: 'present', m: 'mixed' }[c] ?? '' }));
  expect(changeIn(heard('pp-pnmnnn'))).toEqual({ part: 4, key: 'tense', before: 'past', after: 'present' });
  for (const no of ['pppppppp', 'ppnnppnn', 'pppppppppn', 'npppppppp', 'pppp--pp', 'pppppppppppppnn']) expect(changeIn(heard(no))).toBeNull();
  // Read by 0.6.0 before, or by a later version: nothing to say.
  expect(changeIn([{}, {}, {}, {}])).toBeNull();
});

test('Stop: no request after it, and what was read is known the next time', async () => {
  const stop = new AbortController();
  const known = new Map<string, Heard>();
  const s = server((h) => { stop.abort(); return h; });
  await expect(read(s, DOC, { signal: stop.signal, known })).rejects.toBeInstanceOf(Stopped);
  expect(s.log.length).toBe(1);
  // The answer that came together with the stop is not used, so it is asked for again.
  expect(known.size).toBe(0);
  const half = server((h) => { if (half.log.length === 2) stopLater.abort(); return h; });
  const stopLater = new AbortController();
  await expect(read(half, DOC, { signal: stopLater.signal, known })).rejects.toBeInstanceOf(Stopped);
  const again = server();
  expect(says(await read(again, DOC, { known }))).toEqual(THINGS.map((t) => `Of the ${t}`));
  expect(again.log.length).toBe(requestsFor(pieceOf(DOC)) - 1);
});
