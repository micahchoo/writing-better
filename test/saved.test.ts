import { describe, expect, test } from 'bun:test';
import { asidesOf } from '../src/asides';
import { merge } from '../src/merge';
import { Saved } from '../src/saved';
import { coachingsShown, countNotes, dismiss, forgetTraces, notesFor, putCoaching, undoRemoval } from '../src/store';
import type { NoteStore, StoredNote } from '../src/store';

const P = 'I walked to the harbour before dawn. It was a very important moment for me.';
const DIR = '.obsidian/plugins/writing-better';
const DATA = `${DIR}/data.json`;
let clock = Date.UTC(2026, 11, 1);

/** A folder on a disk that can be full, locked or cut off. */
class Disk {
  files = new Map<string, { text: string; mtime: number }>();
  locked = new Set<string>();
  isFull = false;
  /** Dates come in steps of this many ms, as on a USB stick. */
  step = 1;
  written = 0;
  put(path: string, text: string, mtime = ++clock) {
    this.files.set(path, { text, mtime });
  }
  text(path: string) {
    const f = this.files.get(path);
    if (!f) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    if (this.locked.has(path)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return f.text;
  }
  private save(path: string, text: string, added: string) {
    if (this.isFull) throw new Error('ENOSPC');
    if (this.locked.has(path)) throw new Error('EACCES');
    this.written += added.length;
    this.put(path, text);
  }
  read = async (p: string) => this.text(p);
  write = async (p: string, t: string) => this.save(p, t, t);
  append = async (p: string, t: string) => this.save(p, (this.files.get(p)?.text ?? '') + t, t);
  copy = async (p: string, to: string) => this.save(to, this.text(p), this.text(p));
  remove = async (p: string) => void this.files.delete(p);
  stat = async (p: string) => {
    const f = this.files.get(p);
    return f ? { type: 'file' as const, ctime: 0, mtime: Math.floor(f.mtime / this.step) * this.step, size: f.text.length } : null;
  };
  list = async () => ({ files: [...this.files.keys()], folders: [] });
  names(part: string) {
    return [...this.files.keys()].filter((f) => f.includes(part));
  }
}

class Computer {
  saved!: Saved;
  outside = 0;
  private made = 0;
  constructor(readonly name: string, readonly disk = new Disk()) {}
  async start() {
    this.saved = new Saved({
      disk: this.disk,
      dir: DIR,
      computer: this.name,
      // Obsidian's: indented, with the time of the call, and quiet when it fails.
      saveData: async (d) => {
        try {
          await this.disk.write(DATA, JSON.stringify(d, null, 2));
        } catch { /* quiet */ }
      },
      onOutside: () => void this.outside++,
      onTrouble: () => {},
      now: () => ++clock,
      wait: async () => {},
    });
    await this.saved.open();
    return this;
  }
  async act(f: (s: NoteStore) => NoteStore) {
    this.saved.update(f(this.saved.store));
    await this.saved.flush();
  }
  async coach() {
    const id = this.name + String(++this.made).padStart(3, '0');
    const quote = `quote${id}`;
    // No word is in two paragraphs, or the plugin takes one for an edit of the other.
    const paragraph = `${quote} ${Array.from('abcdefghij', (w) => `${w}${id}`).join(' ')}.`;
    const note: StoredNote = { id, paragraph, quote, source: 'own', diagnosis: `why ${id}`, move: 'm', check: '', claim: 'c', family: 'presence', level: 'idea', offered: [], at: clock };
    await this.act((s) => putCoaching(s, 'a.md', paragraph, { id: note.id, paragraph, sayback: 's', job: '', at: clock, notes: [note] }, clock));
    return note.id;
  }
  dismiss = (id: string) => this.act((s) => dismiss(s, 'a.md', id, P, clock));
  ids = () => notesFor(this.saved.store, 'a.md').map((n) => n.id).sort();
  kinds = () => this.saved.troubles.map((t) => t.kind);
  data = () => JSON.parse(this.disk.text(DATA)) as { settings: Record<string, unknown>; store: NoteStore };
}
const send = (from: Computer, to: Computer, path = DATA, mtime?: number) => to.disk.put(path, from.disk.text(path), mtime);

describe('where the writer rewrote is forgotten', () => {
  const rewrote = (note: string) => (s: NoteStore): NoteStore => ({ ...s, outcomes: [...s.outcomes, { note, at: clock, source: 'own', family: 'presence', level: 'idea', outcome: 'rewritten', delta: 0, trace: { path: 'a.md', made: clock, rows: 'abcdef', quote: '2.abcdef' } }] });
  const codes = (c: Computer) => [...c.disk.files].filter(([, f]) => f.text.includes('"rows"')).map(([p]) => p.replace(/-\d+\.jsonl$/, ''));
  test('the codes leave the files at once, and those of another computer as soon as it hears of it', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    await a.act(rewrote('x'));
    await b.act(rewrote('y'));
    const [mine, theirs] = [await a.coach(), await b.coach()];
    for (const f of b.disk.names('notes-')) send(b, a, f);
    send(b, a);
    await a.saved.look();
    expect(codes(a).sort()).toEqual([DATA, `${DIR}/notes-aaaaaa`, `${DIR}/notes-bbbbbb`]);
    await a.act(forgetTraces);
    expect(codes(a)).toEqual([`${DIR}/notes-bbbbbb`]);
    expect(a.disk.names('notes-aaaaaa')).toHaveLength(1);
    for (const f of a.disk.names('notes-aaaaaa')) send(a, b, f);
    await b.saved.look();
    expect(codes(b)).toEqual([]);
    const written = b.disk.written;
    await b.saved.look();
    expect([b.disk.written, b.ids(), (await b.start()).ids(), (await a.start()).ids()]).toEqual([written, [mine, theirs], [mine, theirs], [mine, theirs]]);
  });
  test('the disk is full: nothing is lost, and the codes go when it can be written', async () => {
    const a = await new Computer('aaaaaa').start();
    await a.act(rewrote('x'));
    const id = await a.coach();
    a.disk.isFull = true;
    await a.act(forgetTraces);
    expect(codes(a)).toHaveLength(2);
    a.disk.isFull = false;
    await a.saved.look();
    expect([codes(a), a.ids(), a.kinds()]).toEqual([[], [id], []]);
  });
});

describe('another computer writes data.json', () => {
  test('its notes join ours, also when its file has an older date, and ours go back to it', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const [mine, theirs] = [await a.coach(), await b.coach()];
    send(b, a, DATA, 5);
    await a.saved.look();
    expect([a.ids(), a.outside]).toEqual([[mine, theirs], 1]);
    expect(countNotes(a.data().store)).toBe(2);
    send(a, b);
    await b.saved.look();
    expect(b.ids()).toEqual([mine, theirs]);
  });
  test('it arrives just before a save: the save does not cover it', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    await a.coach();
    const theirs = await b.coach();
    send(b, a);
    await a.coach();
    expect(countNotes(a.data().store)).toBe(3);
    expect(a.ids()).toContain(theirs);
  });
  test('it arrives just after a save, before the plugin looked: it is still read', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const theirs = await b.coach();
    const write = a.disk.write;
    a.disk.write = async (p, t) => {
      await write(p, t);
      if (p === DATA) send(b, a, DATA, 5);
    };
    await a.coach();
    a.disk.write = write;
    await a.saved.look();
    expect(a.ids()).toContain(theirs);
    expect(countNotes(a.data().store)).toBe(2);
  });
  test('it arrives while Obsidian is closed and replaces ours: ours come back', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const [mine, theirs] = [await a.coach(), await b.coach()];
    send(b, a);
    await a.start();
    expect(a.ids()).toEqual([mine, theirs]);
    expect(countNotes(a.data().store)).toBe(2);
  });
  test('two open computers come to rest: a file that says nothing new is not answered', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    await a.coach();
    await b.coach();
    let rounds = 0;
    for (let was = ''; was !== a.disk.text(DATA) + b.disk.text(DATA); rounds++) {
      was = a.disk.text(DATA) + b.disk.text(DATA);
      send(a, b);
      await b.saved.look();
      send(b, a);
      await a.saved.look();
    }
    expect(rounds).toBeLessThan(4);
    const { written } = a.disk;
    await a.saved.look();
    expect(a.disk.written).toBe(written);
  });
  test('the file of a computer that never comes back is read where a sync tool brought it', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const [mine, theirs] = [await a.coach(), await b.coach()];
    send(b, a, b.disk.names('notes-bbbbbb')[0]);
    await a.saved.look();
    expect(a.ids()).toEqual([mine, theirs]);
  });
  test('its settings are used', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    b.saved.updateSettings({ model: 'other' });
    await b.saved.flush();
    send(b, a);
    await a.saved.look();
    expect([a.saved.settings, a.outside]).toEqual([{ model: 'other' }, 1]);
  });
});

describe('settings', () => {
  const set = async (c: Computer, changes: Record<string, unknown>) => {
    c.saved.updateSettings(changes);
    await c.saved.flush();
  };
  const shown = (c: Computer) => [c.saved.settings.model, c.data().settings.model];
  test('what is changed here outlives its own save, whatever file is there', async () => {
    const a = await new Computer('aaaaaa').start();
    await set(a, { model: 'one' });
    const old = a.disk.text(DATA);
    for (const mtime of [5, undefined]) {
      a.disk.put(DATA, old.replace('"outcomes"', '"other": 1, "outcomes"'), mtime);
      await set(a, { model: `two${mtime}` });
      expect(shown(a)).toEqual([`two${mtime}`, `two${mtime}`]);
    }
    a.disk.put(DATA, old);
    await a.start();
    expect(shown(a)).toEqual(['twoundefined', 'twoundefined']);
  });
  test('on a disk with coarse dates each change stays, and no false alarm is given', async () => {
    for (const step of [10, 1000, 2000]) {
      const a = await new Computer('aaaaaa').start();
      a.disk.step = step;
      for (let i = 10; i < 40; i++) {
        await set(a, { model: `m${i}` });
        expect([step, ...shown(a), a.kinds()]).toEqual([step, `m${i}`, `m${i}`, []]);
        clock += i * 7;
      }
      // Another computer's file, as long as ours and of the same second.
      const other = await new Computer('bbbbbb').start();
      other.disk.put(DATA, a.disk.text(DATA));
      await other.start();
      await set(other, { model: 'xxx' });
      if (step === 10) continue;
      await a.saved.look();
      a.disk.put(DATA, other.disk.text(DATA), a.disk.files.get(DATA)!.mtime);
      await a.saved.look();
      expect(a.saved.settings.model).toBe('xxx');
    }
  });
  test('two computers changed different settings: both changes stand. The same one: the later stands, on both', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    await set(a, { model: 'one', baseUrl: 'http://one' });
    send(a, b);
    await b.saved.look();
    await set(a, { model: 'two' });
    await set(b, { baseUrl: 'http://two' });
    const early = b.disk.text(DATA);
    send(a, b);
    await b.saved.look();
    a.disk.put(DATA, early);
    await a.saved.look();
    const both = { model: 'two', baseUrl: 'http://two' };
    expect([a.saved.settings, b.saved.settings]).toEqual([both, both]);
    await set(a, { model: 'three' });
    await set(b, { model: 'four' });
    send(b, a);
    await a.saved.look();
    send(a, b);
    await b.saved.look();
    expect([shown(a), shown(b)]).toEqual([['four', 'four'], ['four', 'four']]);
  });
  test('0.3.0 reads them, and what it changes counts, once', async () => {
    const a = await new Computer('aaaaaa').start();
    await set(a, { model: 'one', baseUrl: 'http://one' });
    await a.coach();
    const { settings, store } = a.data();
    expect(settings).toMatchObject({ model: 'one', baseUrl: 'http://one' });
    const { gone: _g, moved: _m, ...by030 } = store;
    const old = JSON.stringify({ settings: { ...settings, model: 'by 0.3.0' }, store: by030 });
    a.disk.put(DATA, old);
    await a.saved.look();
    expect(shown(a)).toEqual(['by 0.3.0', 'by 0.3.0']);
    await set(a, { model: 'later' });
    a.disk.put(DATA, old);
    await a.saved.look();
    await a.start();
    expect(shown(a)).toEqual(['later', 'later']);
  });
  test('0.3.0 changes one twice while it stays open: the last counts, and a later change on a third computer stands', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    await set(a, { model: 'one' });
    send(a, b);
    await b.saved.look();
    const { settings, store } = a.data();
    const { gone: _g, moved: _m, ...by030 } = store;
    const typed = (model: string) => JSON.stringify({ settings: { ...settings, model }, store: by030 });
    for (const model of ['g', 'gemma']) {
      a.disk.put(DATA, typed(model));
      await a.saved.look();
    }
    expect(a.saved.settings.model).toBe('gemma');
    await set(a, { model: 'later' });
    b.disk.put(DATA, typed('gemma'));
    await b.saved.look();
    send(b, a);
    await a.saved.look();
    send(a, b);
    await b.saved.look();
    expect([shown(a), shown(b)]).toEqual([['later', 'later'], ['later', 'later']]);
  });
  test('a key with the name of a thing that every object has', async () => {
    const a = new Computer('aaaaaa');
    a.disk.put(DATA, '{"settings":{"constructor":"x","model":"m"},"store":{"byPath":{},"outcomes":[]}}');
    await a.start();
    expect([a.saved.settings.model, a.saved.settings.constructor as unknown]).toEqual(['m', 'x']);
  });
  test('the settings that 0.3.0 left are used, and an equal one from another computer changes nothing', async () => {
    const old = JSON.stringify({ settings: { model: 'm', baseUrl: 'u' }, store: { byPath: {}, outcomes: [] } });
    const a = new Computer('aaaaaa');
    a.disk.put(DATA, old);
    await a.start();
    expect(a.saved.settings).toEqual({ model: 'm', baseUrl: 'u' });
    a.disk.put(DATA, old.replace('"m"', '"n"'));
    await a.saved.look();
    expect(a.saved.settings.model).toBe('n');
  });
});

describe('0.3.0 used in between', () => {
  test('what it removed and forgot stays removed after the next start', async () => {
    const a = await new Computer('aaaaaa').start();
    const ids = [await a.coach(), await a.coach(), await a.coach()];
    const { settings, store } = a.data();
    const { gone: _g, moved: _m, ...rest } = store;
    const by030 = { ...rest, byPath: { 'a.md': rest.byPath['a.md']!.slice(1) } };
    a.disk.put(DATA, JSON.stringify({ settings, store: by030 }));
    await a.start();
    expect(a.ids()).toEqual(ids.slice(1));
    // A damaged one proves nothing: what is missing there was not removed.
    const b = await new Computer('bbbbbb').start();
    const own = [await b.coach(), await b.coach()];
    const text = b.disk.text(DATA).replace('"quote":', '"qu":').replace(/,\s*"gone": \{\}/, '');
    b.disk.put(DATA, text);
    await b.start();
    expect([b.ids(), b.kinds()]).toEqual([own, ['damaged']]);
  });
});

describe('data.json cannot be read', () => {
  const damage: Record<string, (s: string) => string> = {
    'cut short': (s) => s.slice(0, s.length >> 1),
    empty: () => '',
    'conflict marks of git': (s) => `<<<<<<< HEAD\n${s}\n=======\n${s}\n>>>>>>> b\n`,
    'a list': () => '[]',
    'null': () => 'null',
    'no list of notes in it': (s) => s.replace('"byPath": {', '"byPath": 3, "x": {'),
    'one note damaged': (s) => s.replace('"quote":', '"qu":'),
    'one Coaching null': (s) => s.replace('"a.md": [', '"a.md": [ null,'),
    'the store null': () => '{"settings":{},"store":null}',
  };
  for (const [name, by] of Object.entries(damage)) {
    test(`${name}: it is kept byte for byte, the notes and settings are there, and the plugin saves again`, async () => {
      const a = await new Computer('aaaaaa').start();
      a.saved.updateSettings({ model: 'mine' });
      const ids = [await a.coach(), await a.coach()];
      const bad = by(a.disk.text(DATA));
      expect(bad).not.toBe(a.disk.text(DATA));
      a.disk.put(DATA, bad);
      await a.start();
      const [kept] = a.disk.names('data.damaged-');
      expect(a.disk.text(kept as string)).toBe(bad);
      expect(a.saved.troubles).toMatchObject([{ kind: 'damaged', path: kept, settingsLost: false, found: 2 }]);
      expect([a.ids(), a.data().settings.model]).toEqual([ids, 'mine']);
      await a.coach();
      expect(countNotes(a.data().store)).toBe(3);
      await a.start();
      expect(a.disk.names('data.damaged-')).toHaveLength(1);
      expect(a.ids()).toHaveLength(3);
    });
  }
  test('with no other copy, as after 0.3.0: the file is kept, and the person is told that the settings went too', async () => {
    const a = new Computer('aaaaaa');
    a.disk.put(DATA, '{"settings":{"model":"x"},"store":{"byPa');
    await a.start();
    expect(a.saved.troubles).toMatchObject([{ kind: 'damaged', settingsLost: true, found: 0, part: false }]);
    await a.coach();
    expect(countNotes(a.data().store)).toBe(1);
    expect(a.disk.text(a.disk.names('data.damaged-')[0] as string)).toBe('{"settings":{"model":"x"},"store":{"byPa');
  });
  test('while Obsidian is open: the same, and a good copy put in its place later is added', async () => {
    const a = await new Computer('aaaaaa').start();
    const first = await a.coach();
    const good = a.disk.text(DATA);
    const b = await new Computer('aaaaaa').start();
    b.disk.put(DATA, good.slice(0, 200));
    await b.saved.look();
    expect(b.kinds()).toEqual(['damaged']);
    b.disk.put(DATA, good, 7);
    await b.saved.look();
    expect(b.ids()).toEqual([first]);
  });
  test('it has the settings of this version and no store, or an empty one: nothing is taken for removed', async () => {
    for (const isEmpty of [false, true]) {
      const a = await new Computer('aaaaaa').start();
      const id = await a.coach();
      const text = JSON.stringify({ settings: a.data().settings, ...(isEmpty ? { store: { byPath: {}, outcomes: [] } } : {}) });
      a.disk.put(DATA, text);
      await a.saved.look();
      expect([a.ids(), countNotes(a.data().store), a.kinds()]).toEqual([[id], 1, isEmpty ? [] : ['damaged']]);
      if (!isEmpty) expect(a.disk.text(a.disk.names('.damaged-')[0] as string)).toBe(text);
    }
  });
  test('a file that was only half written when it was first read is not called damaged', async () => {
    const a = await new Computer('aaaaaa').start();
    await a.coach();
    const whole = a.disk.text(DATA);
    a.disk.put(DATA, whole.slice(0, 300));
    let reads = 0;
    const read = a.disk.read;
    a.disk.read = async (p) => {
      if (p === DATA && ++reads === 2) a.disk.put(DATA, whole);
      return read(p);
    };
    await a.start();
    expect([a.kinds(), a.disk.names('damaged')]).toEqual([[], []]);
  });
  test('it cannot be opened: it is not written, new notes are saved beside it, and it joins when it opens', async () => {
    const a = await new Computer('aaaaaa').start();
    const old = await a.coach();
    const text = a.disk.text(DATA);
    a.disk.locked.add(DATA);
    await a.start();
    const added = await a.coach();
    expect(a.kinds()).toEqual(['locked']);
    a.disk.locked.clear();
    expect(a.disk.text(DATA)).toBe(text);
    await a.saved.look();
    expect([a.kinds(), a.ids(), countNotes(a.data().store)]).toEqual([[], [old, added], 2]);
  });
  test('it cannot be copied because the disk is full: it is left alone', async () => {
    const a = new Computer('aaaaaa');
    a.disk.put(DATA, '{"cut');
    a.disk.isFull = true;
    await a.start();
    await a.coach();
    expect(a.disk.text(DATA)).toBe('{"cut');
    expect(a.kinds().sort()).toEqual(['locked', 'unsaved']);
    a.disk.isFull = false;
    await a.saved.look();
    expect([a.kinds(), countNotes(a.data().store), a.disk.text(a.disk.names('data.damaged-')[0] as string)]).toEqual([['damaged'], 1, '{"cut']);
  });
});

describe('the file of this computer', () => {
  test('a disk that is full loses nothing: the change is saved when it can be', async () => {
    const a = await new Computer('aaaaaa').start();
    const first = await a.coach();
    a.disk.isFull = true;
    const second = await a.coach();
    expect(a.kinds()).toContain('unsaved');
    a.disk.isFull = false;
    await a.saved.look();
    expect(a.kinds()).toEqual([]);
    a.disk.files.delete(DATA);
    await a.start();
    expect(a.ids()).toEqual([first, second]);
  });
  test('cut off in its last line: the rest is read, the damaged file is kept, and the next change is whole', async () => {
    const a = await new Computer('aaaaaa').start();
    const [first] = [await a.coach(), await a.coach()];
    const own = a.disk.names('notes-aaaaaa')[0] as string;
    const cut = a.disk.text(own).slice(0, -40);
    a.disk.put(own, cut);
    a.disk.files.delete(DATA);
    await a.start();
    expect(a.ids()).toEqual([first]);
    expect(a.disk.text(a.disk.names('.damaged-')[0] as string)).toBe(cut);
    const third = await a.coach();
    a.disk.files.delete(DATA);
    await a.start();
    expect(a.ids()).toEqual([first, third]);
    expect(a.disk.names('.damaged-')).toHaveLength(1);
  });
  test('damaged while data.json is sound: the count of what is there is right', async () => {
    const a = await new Computer('aaaaaa').start();
    const ids = [await a.coach(), await a.coach(), await a.coach()];
    a.disk.put(a.disk.names('notes-aaaaaa')[0] as string, '\0'.repeat(900));
    await a.start();
    expect(a.saved.troubles).toMatchObject([{ kind: 'damaged', part: false, settingsLost: false, found: 3 }]);
    expect(a.ids()).toEqual(ids);
    a.disk.files.delete(DATA);
    await a.start();
    expect(a.ids()).toEqual(ids);
  });
  test('it can be opened again while Obsidian is open: it joins, and nothing is said any more', async () => {
    const a = await new Computer('aaaaaa').start();
    const first = await a.coach();
    const own = a.disk.names('notes-aaaaaa')[0] as string;
    a.disk.locked.add(own);
    a.disk.files.delete(DATA);
    await a.start();
    expect([a.ids(), a.kinds()]).toEqual([[], ['locked']]);
    a.disk.locked.clear();
    await a.saved.look();
    expect([a.ids(), a.kinds()]).toEqual([[first], []]);
  });
  test('it cannot be opened: it stays, and what is made meanwhile is not lost later', async () => {
    const a = await new Computer('aaaaaa').start();
    const ids = [await a.coach()];
    const own = a.disk.names('notes-aaaaaa')[0] as string;
    const text = a.disk.text(own);
    a.disk.locked.add(own);
    a.disk.files.delete(DATA);
    for (let i = 0; i < 2; i++) {
      await a.start();
      ids.push(await a.coach());
    }
    expect(a.disk.files.get(own)?.text).toBe(text);
    a.disk.locked.clear();
    await a.start();
    expect(a.ids()).toEqual([...new Set(ids)].sort());
  });
  test('it stays in proportion to what it says', async () => {
    const a = await new Computer('aaaaaa').start();
    await a.coach();
    for (let i = 0; i < 400; i++) a.saved.updateSettings({ model: `m${i}`, baseUrl: 'x'.repeat(900) });
    await a.saved.flush();
    const size = () => a.disk.names('notes-aaaaaa').reduce((n, f) => n + a.disk.text(f).length, 0);
    expect(size()).toBeGreaterThan(300_000);
    await a.start();
    expect(size()).toBeLessThan(5000);
    expect([a.ids().length, a.saved.settings.model]).toEqual([1, 'm399']);
  });
  test('each start with a change makes a new one, and they do not pile up', async () => {
    const a = new Computer('aaaaaa');
    const want: string[] = [];
    const counts: number[] = [];
    for (let i = 0; i < 30; i++) {
      await a.start();
      want.push(await a.coach());
      counts.push(a.disk.names('notes-aaaaaa').length);
    }
    expect([Math.max(...counts), counts[1]]).toEqual([8, 2]);
    a.disk.files.delete(DATA);
    expect((await a.start()).ids()).toEqual(want);
  });
  test('the file that replaces the others was cut off: they are still read, and nothing is said', async () => {
    const a = await new Computer('aaaaaa').start();
    const id = await a.coach();
    const number = Number(/-(\d+)\.jsonl/.exec(a.disk.names('notes-aaaaaa')[0] as string)?.[1]);
    a.disk.put(`${DIR}/notes-aaaaaa-${number + 1}.jsonl`, '{"all":true,"settings":{"mod');
    a.disk.files.delete(DATA);
    await a.start();
    expect([a.ids(), a.kinds(), a.disk.names('notes-aaaaaa').length]).toEqual([[id], [], 1]);
    // Alone, it is not the half of anything that is still here.
    const own = a.disk.names('notes-aaaaaa')[0] as string;
    a.disk.put(own, '{"all":true,"settings":{"mod');
    a.disk.files.delete(DATA);
    await a.start();
    expect(a.kinds()).toEqual(['damaged']);
  });
  test('the text of a removed note leaves it after 30 days', async () => {
    const a = await new Computer('aaaaaa').start();
    const [first, second] = [await a.coach(), await a.coach()];
    await a.dismiss(first);
    const holds = () => a.disk.names('notes-aaaaaa').some((f) => a.disk.text(f).includes(`why ${first}`));
    await a.start();
    expect(holds()).toBe(true);
    clock += 31 * 86_400_000;
    await a.start();
    expect([a.ids(), holds()]).toEqual([[second], false]);
  });
  test('the words of a dismissed Aside leave every file of the plugin after 30 days, also those that came from another computer, and then the files rest', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const quote = 'It was a very important moment';
    const { asides } = asidesOf([{ severity: 'secondary', level: 'line', family: 'economy', claim: 'why it matters is not said', quote }], P);
    await a.act((s) => putCoaching(s, 'a.md', P, { id: 'r', paragraph: P, sayback: 's', job: '', at: clock, notes: [], asides }, clock));
    const swap = async () => {
      for (const [x, y] of [[a, b], [b, a]] as const) {
        for (const f of y.disk.names(`notes-${x.name}`)) await y.disk.remove(f);
        for (const f of [DATA, ...x.disk.names(`notes-${x.name}`)]) send(x, y, f);
        await y.saved.look();
      }
    };
    await swap();
    await a.act((s) => dismiss(s, 'a.md', asides[0]?.id ?? '', P, clock));
    await swap();
    const holds = () => [a, b].flatMap((x) => [...x.disk.files].filter(([, f]) => f.text.includes('why it matters')).map(([path]) => path));
    clock += 29 * 86_400_000;
    await a.start();
    await b.start();
    expect(holds().length).toBeGreaterThan(3);
    clock += 2 * 86_400_000;
    // One computer looks first and tells the other, which then has a file of its own with the old words.
    await a.saved.look();
    await swap();
    await a.start();
    await b.start();
    await swap();
    expect(holds()).toEqual([]);
    expect(coachingsShown(b.saved.store, 'a.md').map((c) => [c.asides, c.emptied])).toEqual([[[], true]]);
    await swap();
    const written = [a.disk.written, b.disk.written];
    await swap();
    await swap();
    expect([a.disk.written, b.disk.written]).toEqual(written);
  });
  test('an API key that someone wrote in data.json goes to no other file', async () => {
    const a = new Computer('aaaaaa');
    a.disk.put(DATA, JSON.stringify({ settings: { model: 'm', apiKey: 'not-a-real-key' }, store: { byPath: {}, outcomes: [] } }));
    await a.start();
    await a.coach();
    expect([...a.disk.files.values()].filter((f) => f.text.includes('not-a-real-key'))).toEqual([]);
  });
});

describe('the file of another computer', () => {
  test('torn in the middle and at the end: its sound lines are read, nobody writes there, and the whole file joins later', async () => {
    const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
    const mine = await a.coach();
    const theirs = [await b.coach(), await b.coach(), await b.coach()];
    await b.dismiss(theirs[0] as string);
    const path = b.disk.names('notes-bbbbbb')[0] as string;
    const whole = b.disk.text(path);
    const lines = whole.split('\n');
    const second = lines.findIndex((l) => l.includes(`why ${theirs[1]}`));
    const torn = lines.map((l, i) => (i === second ? l.slice(0, l.length >> 1) + '\0\0' : l)).join('\n') + '\n{"store":{"by';
    a.disk.put(path, torn);
    await a.saved.look();
    expect([a.ids(), a.kinds(), a.disk.text(path) === torn]).toEqual([[mine, theirs[2] as string], [], true]);
    await a.start();
    expect([a.ids(), a.kinds(), a.disk.names('damaged')]).toEqual([[mine, theirs[2] as string], [], []]);
    a.disk.put(path, whole);
    await a.saved.look();
    expect(a.ids()).toEqual([mine, theirs[1] as string, theirs[2] as string]);
  });
});

test('two windows with one name write their first note at one moment: both notes are in files', async () => {
  const disk = new Disk();
  const [a, b] = [await new Computer('aaaaaa', disk).start(), await new Computer('aaaaaa', disk).start()];
  Object.assign(b, { made: 500 });
  // The disk takes its time for the second file.
  const { write } = disk;
  let writes = 0;
  disk.write = async (p, t) => {
    if (writes++) for (let i = 0; i < 50; i++) await null;
    await write(p, t);
  };
  await Promise.all([a.coach(), b.coach()]);
  expect([a.kinds(), b.kinds()]).toEqual([[], []]);
  disk.files.delete(DATA);
  expect((await a.start()).ids()).toEqual(['aaaaaa001', 'aaaaaa501']);
});

test('two windows on one vault, with one name or with two: no note and no setting is lost, and each sees the other', async () => {
  for (const names of [['aaaaaa', 'aaaaaa'], ['aaaaaa', 'bbbbbb']] as const) {
    for (let seed = 1; seed <= 60; seed++) {
      let q = seed * 7919;
      const pick = (n: number) => {
        q = (Math.imul(q, 1664525) + 1013904223) >>> 0;
        return Math.floor((q / 2 ** 32) * n);
      };
      const disk = new Disk();
      const open = names.map((n) => new Computer(n, disk));
      for (const c of open) await c.start();
      const want = new Set<string>();
      let model = '';
      for (let i = 0; i < 40; i++) {
        const c = open[pick(2)] as Computer;
        const what = pick(6);
        // The same moment in both windows.
        if (what === 0) {
          const [x, y] = await Promise.all(open.map((o, n) => {
            Object.assign(o, { made: 100 * (n + 1) + i });
            return o.coach();
          }));
          want.add(x as string).add(y as string);
        } else if (what < 3) {
          Object.assign(c, { made: 500 + i });
          want.add(await c.coach());
        } else if (what === 3 && c.ids().length) {
          const id = c.ids()[0] as string;
          await c.dismiss(id);
          want.delete(id);
        } else if (what === 4) {
          await c.saved.look();
          c.saved.updateSettings({ model: model = `m${i}` });
          await c.saved.flush();
        } else if (pick(3) === 0) await c.start();
        else await c.saved.look();
      }
      for (const c of [...open, ...open]) await c.saved.look();
      for (const c of open) expect([seed, c.ids(), c.kinds()]).toEqual([seed, [...want].sort(), []]);
      if (model) expect(open.map((c) => c.saved.settings.model)).toEqual([model, model]);
      const next = await new Computer(names[0], disk).start();
      expect([seed, next.ids()]).toEqual([seed, [...want].sort()]);
      disk.files.delete(DATA);
      for (const c of open) await c.start();
      expect([seed, open[0]!.ids(), open[1]!.ids()]).toEqual([seed, [...want].sort(), [...want].sort()]);
    }
  }
});

test('a plugin that was turned off saves what it had to save, and then leaves the files alone', async () => {
  const [a, b] = [await new Computer('aaaaaa').start(), await new Computer('bbbbbb').start()];
  await b.coach();
  const last = a.coach();
  a.saved.close();
  await last;
  expect(countNotes(a.data().store)).toBe(1);
  send(b, a);
  await a.saved.look();
  expect(a.disk.text(DATA)).toBe(b.disk.text(DATA));
});

test('opening a vault that never used the plugin writes nothing; opening 0.3.0 data leaves data.json as it is', async () => {
  const a = await new Computer('aaaaaa').start();
  expect(a.disk.files.size).toBe(0);
  const old = JSON.stringify({ settings: { model: 'm' }, store: { byPath: { 'a.md': [{ paragraph: P, sayback: 's', job: '', at: 1, notes: [{ id: '1-0-0', quote: 'before dawn', paragraph: P, at: 1 }] }] }, outcomes: [], removals: [], deleted: {} } });
  a.disk.put(DATA, old);
  await a.start();
  expect([a.disk.text(DATA) === old, a.ids()]).toEqual([true, ['1-0-0']]);
});

test('random: a sync tool puts any old file in any place, Obsidian stops at any time, files are cut: every note is right', async () => {
  let restarts = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let r = seed * 7919;
    const pick = (n: number) => {
      r = (Math.imul(r, 1664525) + 1013904223) >>> 0;
      return Math.floor((r / 2 ** 32) * n);
    };
    const all = await Promise.all(['aaaaaa', 'bbbbbb', 'cccccc'].map((n) => new Computer(n).start()));
    const old: string[] = [];
    const want = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const c = all[pick(3)] as Computer;
      const what = pick(8);
      const here = c.ids();
      if (what < 2) want.add(await c.coach());
      else if (what === 2 && here.length) {
        // Only a note that no other computer brings back at the same time, so that the right answer is known.
        const id = here[pick(here.length)] as string;
        if (!id.startsWith(c.name)) continue;
        await c.dismiss(id);
        want.delete(id);
        if (pick(2)) {
          await c.act((s) => undoRemoval(s, 'a.md', P, clock));
          want.add(id);
        }
      } else if (what < 6 && old.length) {
        c.disk.put(DATA, old[pick(old.length)] as string, pick(2) ? undefined : pick(1000));
        if (pick(2)) await c.saved.look();
      } else if (what === 6) {
        restarts++;
        await c.start();
      } else if (what === 7 && c.disk.files.has(DATA)) {
        const text = c.disk.text(DATA);
        c.disk.put(DATA, text.slice(0, pick(text.length)));
        await c.start();
      }
      if (c.disk.files.has(DATA) && !c.disk.text(DATA).endsWith('x')) {
        try {
          JSON.parse(c.disk.text(DATA));
          old.push(c.disk.text(DATA));
        } catch { /* cut short */ }
      }
    }
    for (let i = 0; i < 2; i++) for (const x of all) for (const y of all) {
      if (x === y) continue;
      if (x.disk.files.has(DATA)) send(x, y);
      await y.start();
    }
    for (const c of all) expect([seed, c.ids()]).toEqual([seed, [...want].sort()]);
    expect(merge(all[0]!.saved.store)).toEqual(merge(all[1]!.saved.store));
  }
  expect(restarts).toBeGreaterThan(100);
});
