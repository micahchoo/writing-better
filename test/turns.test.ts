import { expect, test } from 'bun:test';
import { Stopped } from '../src/llm';
import { Turns } from '../src/turns';

const rest = async () => { for (let i = 0; i < 10; i++) await new Promise((done) => setImmediate(done)); };
/** A server that answers when it is told to, and writes down in which order it was asked. */
function server() {
  const log: string[] = [];
  const waiting: (() => void)[] = [];
  let open = 0;
  let most = 0;
  const send = (name: string) => async () => {
    log.push(name);
    most = Math.max(most, ++open);
    await new Promise<void>((done) => waiting.push(done));
    open--;
    return name;
  };
  const answer = async () => { waiting.shift()?.(); await rest(); };
  return { log, send, answer, most: () => most };
}
const on = () => new AbortController().signal;

test('what the writer asks for goes after the answer that is under way, to its end, and then the run goes on', async () => {
  const turns = new Turns();
  const s = server();
  const run = (async () => { for (const n of ['run 1', 'run 2', 'run 3']) await turns.run(s.send(n), on()); })();
  await rest();
  const ask = (name: string) => turns.ask(async () => { for (const n of [1, 2]) await s.send(`${name} ${n}`)(); }, on());
  const [a, b] = [ask('a'), ask('b')];
  for (let i = 0; i < 7; i++) await s.answer();
  await Promise.all([run, a, b]);
  expect([s.log, s.most()]).toEqual([['run 1', 'a 1', 'a 2', 'b 1', 'b 2', 'run 2', 'run 3'], 1]);
});

test('stopped while it waits: it sends nothing, and holds up nobody', async () => {
  const turns = new Turns();
  const s = server();
  const stopper = new AbortController();
  const run = (async () => { for (const n of ['run 1', 'run 2']) await turns.run(s.send(n), on()); })();
  await rest();
  const a = turns.ask(async () => { await s.send('a')(); }, stopper.signal);
  const b = turns.ask(async () => { await s.send('b')(); }, on());
  const ended = a.catch((e: unknown) => e);
  stopper.abort();
  expect(await ended).toBeInstanceOf(Stopped);
  for (let i = 0; i < 3; i++) await s.answer();
  await Promise.all([run, b]);
  expect([s.log, s.most()]).toEqual([['run 1', 'b', 'run 2'], 1]);
});

test('the run is stopped while the writer’s own request is under way: that one goes on', async () => {
  const turns = new Turns();
  const s = server();
  const stopper = new AbortController();
  const a = turns.ask(async () => { await s.send('a')(); }, on());
  await rest();
  const run = turns.run(s.send('run'), stopper.signal).catch((e: unknown) => e);
  stopper.abort();
  expect(await run).toBeInstanceOf(Stopped);
  await s.answer();
  await a;
  expect(s.log).toEqual(['a']);
});

test('a request that fails gives the turn on', async () => {
  const turns = new Turns();
  const bad = async () => { throw new Error('x'); };
  await expect(turns.run(bad, on())).rejects.toThrow('x');
  await expect(turns.ask(bad, on())).rejects.toThrow('x');
  expect(await turns.run(async () => 1, on())).toBe(1);
});
