// "See your rewrites": which places count, what is kept of them, and how it goes away.
import { describe, expect, test } from 'bun:test';
import { withBefore } from '../src/before';
import { Elsewhere, placeIn } from '../src/elsewhere';
import { Clock, merge, stamp } from '../src/merge';
import { adoptMoved, clearDone, dismiss, emptyStore, forgetTraces, loadStore, noteState, placesOf, putCoaching, readStore, removePath, renameFolder, renamePath, tidy, tracesFound, undoRemoval } from '../src/store';
import type { NoteStore, StoredNote } from '../src/store';
import { Looked, TRACE_LIMIT, openingOf, rewrittenElsewhere } from '../src/traces';

const DAY = 86_400_000;
let time = Date.UTC(2026, 11, 1);
/** A paragraph of its own for each number, with words for a note to be about. */
const OPENERS = ['The ferry left at six and my father stood on the pier with his hat in both hands', 'My aunt kept the shop open all that winter although nobody asked about the price of coal', 'In spring the letters stopped and the postman crossed the road before he reached our gate', 'We carried the piano down four flights and nobody spoke until it stood in the van', 'The guide counted twelve of us at the gate and then she counted all of us again'];
const para = (i: number, words = 'it was really very quiet') => `${OPENERS[i]}, and ${words} there. Later number ${i} was painted green.`;
const doc = (i: number, words?: string) => `# ${i}\n\n${para(i, words)}\n\nAnother part, number ${'abcdefgh'[i]}, stands below it.\n`;
const QUOTE = 'really very quiet';
const DONE = 'it was still';

class PC {
  store: NoteStore = emptyStore();
  files = new Map<string, string>();
  clock: Clock;
  constructor(name = 'aaaaaa') { this.clock = new Clock(name, () => ++time); }
  act(f: (s: NoteStore) => NoteStore) {
    this.store = stamp(this.store, f(this.store), this.clock, 5000).store;
    return this;
  }
  coach(path: string, paragraph: string, quote = QUOTE, family = 'economy') {
    const text = this.files.get(path) ?? '';
    const at = ++time;
    const note: StoredNote = { id: `${at}-0-0-x`, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family, level: 'line', offered: [], at };
    return this.act((s) => putCoaching(s, path, text, withBefore(s, path, text, { id: `${at}.0.x`, paragraph, sayback: 's', job: '', at, notes: [note], asides: [] }), at));
  }
  clear(path: string) { return this.act((s) => clearDone(s, path, this.files.get(path) ?? '', ++time)); }
  /** Coached, rewritten, and cleared unless told otherwise. */
  rewrote(i: number, path = `${i}.md`, isCleared = true) {
    this.files.set(path, doc(i));
    this.coach(path, para(i));
    this.files.set(path, doc(i, DONE));
    return isCleared ? this.clear(path) : this;
  }
  async ask(family = 'economy', path = 'now.md', now = time) {
    const read = async (p: string) => (this.files.has(p) ? new Looked(this.files.get(p) as string) : null);
    return rewrittenElsewhere(this.store, family, { path, look: new Looked(this.files.get(path) ?? '') }, (e) => placesOf(this.store, e), read, now);
  }
  paths = async (...a: Parameters<PC['ask']>) => (await this.ask(...a)).map((r) => r.path).sort();
  traces = () => this.store.outcomes.flatMap((o) => (o.trace ? [o.trace] : []));
}
const three = () => new PC().rewrote(0).rewrote(1).rewrote(2);

describe('the words of the Quote are others now, or only written in another way', () => {
  /** Was it rewritten, as a note that stands and as one that was cleared? */
  async function counts(was: string, now: string, quote = was) {
    const said: boolean[] = [];
    for (const isCleared of [false, true]) {
      const a = new PC().rewrote(0).rewrote(1);
      a.files.set('q.md', doc(3, was));
      a.coach('q.md', para(3, was), quote);
      a.files.set('q.md', doc(3, now));
      if (isCleared) a.clear('q.md');
      said.push((await a.paths()).includes('q.md'));
    }
    expect(said[0]).toBe(said[1] as boolean);
    return said[0];
  }
  const Q = "it wasn't really so quiet with aunt Clara";
  test.each([
    ['bold', Q, Q.replace('really', '**really**')], ['half a word marked', Q, Q.replace('really', 're*al*ly')], ['curly quotes', Q, Q.replace("'", '’')], ['a comma', Q, Q.replace('quiet', 'quiet,')], ['a capital', Q, Q.replace('quiet', 'Quiet')],
    ['a link', Q, Q.replace('Clara', '[[Clara]]')], ['a link with other words', Q, Q.replace('Clara', '[[People/C. Smith|Clara]]')], ['an address', Q, Q.replace('Clara', '[Clara](https://a.example/x_(y))')], ['a footnote', Q, Q.replace('really', 'really[^1]')],
    ['the linked file got another name', 'it was quiet with [[Clara]] again', 'it was quiet with [[People/Clara Smith]] again'], ['a comment', Q, Q.replace('really', '%%really%%')], ['a wrong letter', 'it was realy quiet', 'it was really quiet'], ['two swapped', 'it was quiet wiht us', 'it was quiet with us'],
    ['another spelling', 'the colour was grey at the centre', 'the color was gray at the center'], ['one word for two', 'it was quiet every day', 'it was quiet everyday'], ['a short form', 'it is not quiet', "it isn't quiet"], ['one letter of Chinese', '心里非常难过', '心里非常难受'], ['of Thai', 'มันเศร้ามากจริงๆ', 'มันเศรามากจริงๆ'], ['of Hindi', 'यह बहुत दुखद था', 'यह बहूत दुखद था'],
  ])('%s is no rewriting', async (_, was, now) => {
    expect(await counts(was, now)).toBe(false);
  });
  test.each([
    ['a word cut', Q, Q.replace(' really', '')], ['a word put in', Q, Q.replace('so', 'so very')], ['another word', Q, Q.replace('quiet', 'cold')], ['all others', Q, 'nobody took the salt'], ['a correction and a cut', 'it was realy very quiet', 'it was really quiet'], ['two letters of Chinese', '心里非常难过', '心里非常高兴'], ['Thai', 'มันเศร้ามากจริงๆ', 'ฝนตก'], ['Hindi', 'यह बहुत दुखद था', 'बारिश हुई'],
  ])('%s is', async (_, was, now) => {
    expect(await counts(was, now)).toBe(true);
  });
  test('what changed beside the Quote does not count for it', async () => {
    expect(await counts('nobody at all came and it was realy quiet', 'some people came and it was really quiet', 'was realy quiet')).toBe(false);
  });
  test('the old words are back, but in bold and with a comma', async () => {
    const a = three();
    a.files.set('2.md', doc(2, 'it was **really**, very quiet'));
    expect(await a.paths()).toEqual(['0.md', '1.md']);
  });
  test('in the panel such a note reads as rewritten, as before', () => {
    const now = para(3, 'it was **really** very quiet');
    expect(noteState({ quote: QUOTE, paragraph: para(3) }, now)).toBe('rewritten');
  });
});

describe('which places count', () => {
  test('cleared or still standing, in other notes, each with how its paragraph begins now', async () => {
    const a = new PC().rewrote(0).rewrote(1, '1.md', false);
    const got = await a.ask();
    expect(got.map((r) => [r.path, r.opening.slice(0, 20)])).toEqual([['1.md', 'My aunt kept the sho'], ['0.md', 'The ferry left at si']]);
    expect(await a.paths('economy', '1.md')).toEqual([]);
    expect(await a.paths('voice')).toEqual([]);
  });
  test('one other note is not enough, and one paragraph coached five times is one place', async () => {
    const a = new PC().rewrote(0);
    for (let i = 0; i < 4; i++) a.coach('0.md', para(0, DONE), 'painted green').clear('0.md');
    expect(await a.paths()).toEqual([]);
    expect(await three().paths('economy', '0.md')).toEqual(['1.md', '2.md']);
  });
  test('a note that the writer dismissed does not count, also when its words go later. One cleared by its × after the rewriting does', async () => {
    const a = three();
    a.files.set('3.md', doc(3));
    a.coach('3.md', para(3)).act((s) => dismiss(s, '3.md', s.byPath['3.md']?.[0]?.notes[0]?.id ?? '', doc(3), ++time));
    a.files.set('3.md', doc(3, DONE));
    a.rewrote(4, '4.md', false).act((s) => dismiss(s, '4.md', s.byPath['4.md']?.[0]?.notes[0]?.id ?? '', doc(4, DONE), ++time));
    expect(await a.paths()).toEqual(['0.md', '1.md', '2.md', '4.md']);
  });
  test('an undo takes it back, and the note counts again as one that stands', async () => {
    const a = three().act((s) => undoRemoval(s, '2.md', doc(2, DONE), ++time));
    expect(a.traces()).toHaveLength(2);
    expect(await a.paths()).toEqual(['0.md', '1.md', '2.md']);
    a.files.set('2.md', doc(2));
    expect(await a.paths()).toEqual(['0.md', '1.md']);
  });
  test('the old words are back, the paragraph went, or it is in a comment now: not shown', async () => {
    for (const text of [doc(2), '# 2\n\nOther words.\n', `%%\n${doc(2, DONE)}\n%%\n`, `%%${para(2, DONE)}%%\n`]) {
      const a = three();
      a.files.set('2.md', text);
      expect(await a.paths()).toEqual(['0.md', '1.md']);
    }
  });
  test('words that only moved to another paragraph were not rewritten', async () => {
    const a = three();
    a.files.set('3.md', doc(3));
    a.coach('3.md', para(3));
    a.files.set('3.md', `${doc(3, DONE)}\nIt was ${QUOTE} in here.\n`);
    expect(await a.paths()).toEqual(['0.md', '1.md', '2.md']);
    a.files.set('3.md', `${doc(3, DONE)}\nIt was **Really** very, quiet in here.\n`);
    expect(await a.paths()).toEqual(['0.md', '1.md', '2.md']);
  });
  test('the paragraph was deleted and one like it stands there: it is not taken for it', async () => {
    const day = (n: string, more: string) => `On ${n} I got up at six and walked to the harbour with the dog before breakfast, and ${more}.`;
    const a = new PC().rewrote(0).rewrote(1);
    a.files.set('d.md', `${day('Monday', `the sea was ${QUOTE}`)}\n\n${day('Tuesday', 'a boat had sunk')}\n`);
    a.coach('d.md', day('Monday', `the sea was ${QUOTE}`));
    a.files.set('d.md', `${day('Tuesday', 'a boat had sunk')}\n`);
    expect(await a.paths()).toEqual(['0.md', '1.md']);
    a.clear('d.md');
    expect(a.traces()).toHaveLength(2);
  });
  test('the paragraph went, and a few of its words stand in a new one: that is not the same paragraph', async () => {
    const a = new PC().rewrote(0).rewrote(1).rewrote(2, '2.md', false);
    a.files.set('2.md', 'In spring the letters stopped and the postman crossed over. After that nothing happened for years: my brother married, a mill burned down, they built two bridges, somebody won money.\n');
    expect(await a.paths()).toEqual(['0.md', '1.md']);
  });
  test('a copy is not another note, also when both were rewritten since', async () => {
    const a = new PC().rewrote(0).rewrote(1).rewrote(1, 'copy.md');
    a.files.set('copy.md', doc(1, 'no bell rang'));
    expect((await a.paths()).length).toBe(2);
    expect(await a.paths('economy', 'copy.md')).toEqual([]);
  });
  test('a copy is known by its other paragraphs, or by this one', async () => {
    const own = (rest: string) => { const a = new PC().rewrote(0).rewrote(1); a.files.set('c.md', `${para(1)}\n\n${rest}\n`); a.coach('c.md', para(1)); a.files.set('c.md', `${para(1, DONE)}\n\n${rest}\n`); return a; };
    expect(await own('Nothing else in here is as it was: the bridge fell, a mill burned, somebody moved to another town and wrote home twice, and the river froze in the week before we had to leave for good with all we had and the dog.').paths()).toHaveLength(2);
    const long = 'The river froze in the week before we had to leave, and the dog would not cross it until the baker carried him over.';
    const b = new PC().rewrote(0);
    for (const [path, quote] of [['x.md', 'thick grey ice and nobody fished'], ['y.md', 'two old boats lay in the reeds all day']] as const) {
      const was = 'Under the mill there was thick grey ice and nobody fished, while two old boats lay in the reeds all day long.';
      b.files.set(path, `${long}\n\n${was}\n`);
      b.coach(path, was, quote);
      b.files.set(path, `${long}\n\n${was.replace(quote, 'nothing')}\n`);
      b.clear(path);
    }
    expect(b.traces()).toHaveLength(3);
    expect(await b.paths()).toHaveLength(2);
  });
  test('one paragraph was copied into a long note that is otherwise its own: one place', async () => {
    const rest = (word: string) => Array.from({ length: 12 }, (_, k) => `Then ${word}${k} went over ${k} ${word} hills to find what ${word}${k + 1} had left behind.`).join('\n\n');
    const a = new PC().rewrote(0);
    for (const word of ['oak', 'elm']) {
      a.files.set(`${word}.md`, `${para(1)}\n\n${rest(word)}\n`);
      a.coach(`${word}.md`, para(1));
      a.files.set(`${word}.md`, `${para(1, DONE)}\n\n${rest(word)}\n`);
      a.clear(`${word}.md`);
    }
    expect(a.traces()).toHaveLength(3);
    expect(await a.paths()).toHaveLength(2);
  });
  test('Hindi, and Chinese, which puts no space between words', async () => {
    const a = new PC().rewrote(0);
    const both = [['h.md', 'नदी के किनारे एक पुराना घर था जिसमें कई साल से कोई नहीं रहता था। हर शाम वहाँ एक बहुत ही छोटा दीया जलता था।', 'बहुत ही छोटा', 'मिट्टी का'], ['c.md', '妈妈在厨房里烧水泡茶，爷爷拿着报纸坐在门口，巷子拐角睡着一条非常非常黄的狗。', '非常非常黄的', '黄']] as const;
    for (const [path, text, quote, next] of both) {
      a.files.set(path, text);
      a.coach(path, text, quote);
      a.files.set(path, text.replace(quote, next));
      a.clear(path);
    }
    expect(await a.paths()).toEqual(['0.md', 'c.md', 'h.md']);
  });
});

describe('what is kept', () => {
  test('no word of the writer', () => {
    const [t] = three().traces();
    expect(Object.keys(t ?? {}).sort()).toEqual(['made', 'path', 'quote', 'rows']);
    expect(`${t?.rows}${t?.quote}`).toMatch(/^[0-9a-z.]+$/);
    expect(JSON.stringify(t).length).toBeLessThan(200);
    expect(JSON.stringify(three().store.removals)).not.toContain('rows');
  });
  test('for a year, and no more than 500; what is stripped does not come back from an older file', async () => {
    const a = three();
    const old = loadStore(JSON.parse(JSON.stringify(a.store)), time);
    a.store = tidy(a.store, time + 366 * DAY);
    expect(a.traces()).toEqual([]);
    expect(a.store.outcomes).toHaveLength(3);
    expect(merge(old, a.store).outcomes.filter((o) => o.trace)).toEqual([]);
    a.store = merge(a.store, old);
    expect(a.traces()).toEqual([]);
    const [o] = old.outcomes;
    const many = { ...old, outcomes: Array.from({ length: 700 }, (_, i) => ({ ...o, note: `n${i}`, trace: { ...o?.trace, made: time - i } })) } as NoteStore;
    const kept = tidy(many, time).outcomes.filter((x) => x.trace);
    expect([kept.length, kept.at(-1)?.note]).toEqual([TRACE_LIMIT, `n${TRACE_LIMIT - 1}`]);
    expect(tidy(tidy(many, time), time)).toEqual(tidy(many, time));
  });
  test('a note that still stands counts for a year too', async () => {
    const a = new PC().rewrote(0, '0.md', false).rewrote(1, '1.md', false);
    expect([await a.paths('economy', 'now.md', time + 364 * DAY), await a.paths('economy', 'now.md', time + 366 * DAY)]).toEqual([['0.md', '1.md'], []]);
  });
  test('forgotten: nothing is left, notes from before do not count again, on another computer too', async () => {
    const [a, b] = [three().rewrote(3, '3.md', false), new PC('bbbbbb')];
    b.store = merge(a.store, b.store);
    b.files = a.files;
    a.act(forgetTraces);
    expect([a.traces(), await a.paths()]).toEqual([[], []]);
    b.store = tidy(merge(b.store, a.store), time);
    expect([b.traces(), await b.paths()]).toEqual([[], []]);
    b.clock.see(b.store);
    b.clear('3.md').rewrote(4);
    expect(await b.paths()).toEqual([]);
    b.rewrote(0, 'x.md');
    expect(await b.paths()).toEqual(['4.md', 'x.md']);
  });
  test('a note from before the forgetting that goes after it leaves no codes', () => {
    const a = three().rewrote(3, '3.md', false).act(forgetTraces).clear('3.md');
    expect([a.traces(), a.store.outcomes.length]).toEqual([[], 4]);
    expect(a.rewrote(4).traces()).toHaveLength(1);
  });
  test('ten thousand later acts do not make it remember again', () => {
    const a = three().act(forgetTraces);
    const gone = Object.fromEntries(Array.from({ length: 10_050 }, (_, i) => [`o:${i}`, `zzzzzzzz${(i % 36).toString(36)}-a`]));
    expect(Object.keys(tidy({ ...a.store, gone: { ...a.store.gone, ...gone } }, time).gone)).toContain('k:');
  });
  test('a deleted file: not shown, kept 30 days in case it comes back, then gone', async () => {
    const a = three();
    const text = a.files.get('2.md') as string;
    a.files.delete('2.md');
    a.act((s) => removePath(s, '2.md', ++time));
    expect([await a.paths(), a.traces().length]).toEqual([['0.md', '1.md'], 3]);
    expect(tidy(a.store, time + 31 * DAY).outcomes.filter((o) => o.trace)).toHaveLength(2);
    a.files.set('2.md', text);
    a.act((s) => tracesFound(s, (p) => a.files.has(p)));
    expect(await a.paths()).toEqual(['0.md', '1.md', '2.md']);
    expect(tidy(a.store, time + 31 * DAY).outcomes.filter((o) => o.trace)).toHaveLength(3);
  });
  test('a file or a folder is renamed; another computer that did not hear of it clears under the old name', async () => {
    const a = three().rewrote(3, 'In/3.md');
    const to = (from: string, now: string) => { a.files.set(now, a.files.get(from) as string); a.files.delete(from); };
    const b = new PC('bbbbbb');
    b.store = loadStore(JSON.parse(JSON.stringify(a.rewrote(4, '4.md', false).store)), time);
    b.files = new Map(a.files);
    b.clock.see(b.store);
    b.clear('4.md');
    a.act((s) => renamePath(s, '2.md', 'two.md')).act((s) => renamePath(s, '4.md', 'four.md')).act((s) => renameFolder(s, 'In', 'Out', () => true));
    to('2.md', 'two.md');
    to('4.md', 'four.md');
    to('In/3.md', 'Out/3.md');
    const all = ['0.md', '1.md', 'Out/3.md', 'four.md', 'two.md'];
    expect(await a.paths()).toEqual(all);
    a.store = tidy(merge(a.store, b.store), time);
    expect(await a.paths()).toEqual(all);
    // The names went with the files: they do not hang on the list of moves, which has an end.
    a.store = { ...three().store, moved: [] };
    a.act((s) => renamePath(s, '2.md', 'two.md'));
    expect(a.traces().map((t) => t.path)).toContain('two.md');
    a.act((s) => removePath(s, 'two.md', ++time));
    expect(a.traces().filter((t) => t.lost)).toHaveLength(1);
    const c = new PC().rewrote(3, 'In/3.md').act((s) => renameFolder(s, 'In', 'Out', () => true));
    expect(c.traces().map((t) => t.path)).toEqual(['Out/3.md']);
    // 0.8.0 renamed it, and then the file was deleted here.
    const d = new PC().rewrote(0);
    d.store = { ...d.store, moved: [{ from: '0.md', to: 'zero.md', v: 'zzzzzzzzz-c' }] };
    expect(d.act((s) => removePath(s, 'zero.md', ++time)).traces().map((t) => t.lost)).toEqual([time - 1]);
  });
  test('a file is moved outside Obsidian: if its notes follow it, so does this', async () => {
    const a = three();
    a.coach('2.md', a.files.get('2.md')?.split('\n\n')[2]?.trim() ?? '', 'stands below');
    const text = a.files.get('2.md') as string;
    a.files.delete('2.md');
    a.act((s) => removePath(s, '2.md', ++time));
    a.files.set('new.md', text);
    a.act((s) => adoptMoved(s, '2.md', 'new.md', text));
    expect(await a.paths()).toEqual(['0.md', '1.md', 'new.md']);
    expect(a.traces().map((t) => [t.path, t.lost])).toContainEqual(['new.md', undefined]);
  });
  test('another computer sees that the old name went, later than the rename; then a second file takes that name and is renamed too', async () => {
    const a = three();
    const b = new PC('bbbbbb');
    b.store = merge(a.store, b.store);
    b.clock.see(b.store);
    const to = (from: string, now: string) => { a.files.set(now, a.files.get(from) as string); a.files.delete(from); };
    to('2.md', 'two.md');
    a.act((s) => renamePath(s, '2.md', 'two.md'));
    b.act((s) => removePath(s, '2.md', ++time));
    a.store = merge(a.store, b.store);
    a.clock.see(a.store);
    a.act((s) => tracesFound(s, (p) => a.files.has(p)));
    expect(a.traces().map((t) => [t.path, t.lost])).toContainEqual(['two.md', undefined]);
    a.files.set('2.md', doc(4));
    a.act((s) => renamePath(s, '2.md', 'other.md'));
    to('2.md', 'other.md');
    a.act((s) => tracesFound(s, (p) => a.files.has(p)));
    expect(await a.paths()).toEqual(['0.md', '1.md', 'two.md']);
  });
  test('0.8.0 renamed the file and did not know of the Trace: it goes to the new name when that news is here', () => {
    const a = three();
    a.store = { ...a.store, moved: [{ from: '2.md', to: 'two.md', v: 'zzzzzzzzz-c' }] };
    expect(tracesFound(a.store, (p) => p !== 'two.md')).toBe(a.store);
    expect(a.act((s) => tracesFound(s, (p) => p !== '2.md')).traces().map((t) => t.path)).toContain('two.md');
  });
  test('a damaged Trace is left out, and its Outcome stays', () => {
    const a = three();
    const raw = JSON.parse(JSON.stringify(a.store));
    raw.outcomes[0].trace = { path: 7 };
    raw.outcomes[1].trace = null;
    const { store, damaged } = readStore(raw);
    expect([store.outcomes.length, store.outcomes.filter((o) => o.trace).length, damaged]).toEqual([3, 1, false]);
  });
  test('Outcomes of older versions say nothing of where, and count for nothing', async () => {
    const a = three();
    const old = { ...a.store, outcomes: a.store.outcomes.map(({ trace: _t, ...o }) => o) };
    a.store = loadStore(JSON.parse(JSON.stringify(old)), time);
    expect(await a.paths()).toEqual([]);
  });
});

describe('the look for the panel', () => {
  const later = (ms = 360) => new Promise((done) => setTimeout(done, ms));
  test('reads once for many keys, again after a change, and shows nothing that was forgotten', async () => {
    const a = three();
    let reads = 0;
    let drawn = 0;
    const e = new Elsewhere({ store: () => a.store, read: async (p) => (reads++, a.files.get(p) ?? null), onFound: () => { drawn++; }, now: () => time });
    for (let i = 0; i < 100; i++) e.want('now.md', `text ${i}`, ['economy', 'voice']);
    await later();
    expect([reads, drawn, e.of('economy').length, e.of('voice').length]).toEqual([3, 1, 3, 0]);
    for (let i = 0; i < 100; i++) e.want('now.md', `text ${i}`, ['voice', 'economy']);
    await later();
    expect(reads).toBe(3);
    a.files.delete('2.md');
    e.changed();
    await later();
    expect([drawn, e.of('economy').map((r) => r.path).sort()]).toEqual([2, ['0.md', '1.md']]);
    a.act(forgetTraces);
    e.clear();
    expect(e.of('economy')).toEqual([]);
    e.close();
  });
  test('the place is found in the text as it is when the writer goes there', async () => {
    const a = three();
    const r = (await a.ask()).find((x) => x.path === '0.md');
    if (!r) throw new Error('not found');
    const text = `A new first line.\n\n${doc(0, DONE)}`;
    expect(text.slice(placeIn(r, text)?.from, placeIn(r, text)?.to)).toBe(para(0, DONE));
    expect(placeIn(r, `%%${para(0, DONE)}%%`)).toBeNull();
    expect(placeIn(r, doc(0))).toBeNull();
  });
  test('an opening is cut at a word, and never in the middle of a letter', () => {
    expect(openingOf('Short.')).toBe('Short.');
    expect(openingOf('word '.repeat(40))).toMatch(/word…$/);
    expect(() => encodeURIComponent(openingOf(`a${'😀'.repeat(80)}`) + openingOf('😀'.repeat(80)))).not.toThrow();
  });
});

test('a note about more places than one counts where any of them was rewritten, with or without a clear', async () => {
  for (const how of ['one rewritten', 'all rewritten and cleared']) {
    const pc = new PC();
    for (const i of [0, 1, 2]) {
      const path = `${i}.md`;
      pc.files.set(path, doc(i));
      pc.coach(path, para(i), 'painted green');
      pc.act((s) => ({ ...s, byPath: { ...s.byPath, [path]: (s.byPath[path] ?? []).map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n, also: [{ quote: QUOTE, why: 'w' }] })) })) } }));
      pc.files.set(path, how.startsWith('all') ? doc(i, DONE).replace('painted green', 'left as it was') : doc(i, DONE));
      if (how.startsWith('all')) pc.clear(path);
    }
    expect([how, await pc.paths()]).toEqual([how, ['0.md', '1.md', '2.md']]);
  }
});
