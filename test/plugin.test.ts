// The whole plugin on two computers, with a vault in memory and a sync tool
// that carries files, not renames. Only what `obsidian` gives is a stand-in.
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import type { NoteStore, StoredNote } from '../src/store';

class TFile {
  basename = '';
  extension = 'md';
  constructor(public path: string) {}
}
class TFolder extends TFile {}
class Plugin {
  constructor(readonly app: unknown, readonly manifest: { dir: string }) {}
  register() {}
  registerView() {}
  registerEditorExtension() {}
  addRibbonIcon() {}
  readonly commands = new Map<string, () => void>();
  addCommand({ id, callback, editorCallback, checkCallback, editorCheckCallback }: { editorCheckCallback?: (checking: boolean, editor: unknown, ctx: unknown) => boolean; id: string; callback?: () => void; editorCallback?: (editor: unknown) => void; checkCallback?: (checking: boolean) => boolean }) {
    this.commands.set(id, () => void (callback ?? (editorCallback && (() => editorCallback({}))) ?? (editorCheckCallback && (() => editorCheckCallback(false, {}, { file: new TFile('C.md') }))) ?? (() => checkCallback?.(false)))());
  }
  addSettingTab() {}
  registerInterval() {}
  readonly listeners: [win: unknown, type: string, act: (e: unknown) => void][] = [];
  registerDomEvent(win: unknown, type: string, act: (e: unknown) => void) {
    this.listeners.push([win, type, act]);
  }
  registerEvent() {}
  async saveData(d: unknown) {
    await (this.app as { vault: { adapter: { write(p: string, t: string): Promise<void> } } }).vault.adapter.write(`${this.manifest.dir}/data.json`, JSON.stringify(d));
  }
}
class Nothing { constructor(_: unknown, readonly now?: unknown) {} update() {} open() {} look() {} close() {} }
/** What a server says; a test puts its own here. */
let answer: (r: { url: string; body?: string }) => Promise<{ status: number; text: string }> = async () => ({ status: 0, text: '' });
/** The notices on the screen. */
let notices: string[] = [];
class Shown {
  constructor(private text: string) { notices.push(text); }
  hide() { notices = notices.filter((_, i) => i !== notices.indexOf(this.text)); }
}
void mock.module('obsidian', () => ({ TFile, TFolder, Plugin, Notice: Shown, MarkdownView: class {}, ItemView: Nothing, Modal: Nothing, PluginSettingTab: Nothing, Menu: Nothing, setIcon() {}, FileSystemAdapter: class {}, requestUrl: (r: { url: string; body?: string }) => answer(r), editorInfoField: {}, Keymap: { isModEvent: () => false }, Scope: class { register() {} } }));

const DIR = '.obsidian/plugins/writing-better';
const DATA = `${DIR}/data.json`;
const A = 'The harbour was quiet that morning and very cold for the men who worked there.';
const B = 'My uncle said that to catch any fish you must first learn how to wait calmly.';
let time = Date.UTC(2026, 11, 1);
const realNow = Date.now;
let Main: new (app: unknown, manifest: unknown) => Record<string, any>;
let store: typeof import('../src/store');
beforeAll(async () => {
  Date.now = () => ++time;
  store = await import('../src/store');
  Main = (await import('../src/main')).default as unknown as typeof Main;
});
afterAll(() => {
  Date.now = realNow;
});
const rest = async () => {
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
};

class PC {
  plugin!: Record<string, any>;
  saves = 0;
  readonly disk = new Map<string, { text: string; mtime: number }>();
  readonly notes = new Map<string, string>();
  private files = new Map<string, TFile>();
  on = new Map<string, (...a: unknown[]) => void>();
  leaves: { getContainer(): { win: unknown } }[] = [];
  constructor(readonly local = new Map<string, unknown>()) {}
  async open() {
    this.files = new Map([...this.notes.keys()].map((p) => [p, new TFile(p)]));
    this.on.clear();
    const { disk } = this;
    const get = (p: string) => disk.get(p) ?? (() => { throw new Error('ENOENT'); })();
    const adapter = {
      read: async (p: string) => get(p).text,
      write: async (p: string, text: string) => {
        if (p === DATA) this.saves++;
        disk.set(p, { text, mtime: Date.now() });
      },
      append: async (p: string, t: string) => void disk.set(p, { text: (disk.get(p)?.text ?? '') + t, mtime: Date.now() }),
      copy: async (p: string, to: string) => void disk.set(to, get(p)),
      remove: async (p: string) => void disk.delete(p),
      exists: async (p: string) => disk.has(p),
      list: async () => ({ files: [...disk.keys()], folders: [] }),
      stat: async (p: string) => (disk.has(p) ? { type: 'file', ctime: 0, mtime: get(p).mtime, size: get(p).text.length } : null),
    };
    const at = (p: string) => this.files.get(p) ?? null;
    this.plugin = new Main({
      loadLocalStorage: (k: string) => this.local.get(k) ?? null,
      saveLocalStorage: (k: string, v: unknown) => void this.local.set(k, v),
      secretStorage: { getSecret: () => null, setSecret() {} },
      vault: { adapter, configDir: '.obsidian', on: (e: string, f: () => void) => void this.on.set(e, f), read: async (f: TFile) => this.notes.get(f.path) ?? (() => { throw new Error('ENOENT'); })(), getFileByPath: at, getAbstractFileByPath: at },
      workspace: { on: (e: string, f: () => void) => void this.on.set(e, f), iterateAllLeaves: (f: (leaf: unknown) => void) => this.leaves.forEach(f), onLayoutReady: (f: () => void) => f(), getActiveViewOfType: () => null, getLeavesOfType: () => [], getMostRecentLeaf: () => null },
    }, { id: 'writing-better', dir: DIR });
    this.plugin.recheck = async () => true;
    await this.plugin.onload();
    await rest();
    return this;
  }
  /** The person renames a file or a folder in Obsidian. Of a folder, Obsidian tells first, then of what is in it. */
  async rename(from: string, to: string) {
    const all = [...this.notes].filter(([p]) => p === from || p.startsWith(`${from}/`));
    const moved = all.map(([p, text]) => {
      const file = this.files.get(p) as TFile;
      const now = to + p.slice(from.length);
      this.notes.delete(p);
      this.files.delete(p);
      this.notes.set(now, text);
      this.files.set(now, Object.assign(file, { path: now }));
      return [file, p] as const;
    });
    if (!moved.some(([, p]) => p === from)) this.on.get('rename')?.(new TFolder(to), from);
    for (const m of moved) this.on.get('rename')?.(...m);
    await rest();
  }
  put(path: string, text: string | null) {
    const file = this.files.get(path) ?? new TFile(path);
    const event = text === null ? 'delete' : this.files.has(path) ? 'modify' : 'create';
    if (text === null) {
      this.notes.delete(path);
      this.files.delete(path);
    } else {
      this.notes.set(path, text);
      this.files.set(path, file);
    }
    this.on.get(event)?.(file);
  }
  async coach(path: string, paragraph: string, id: string) {
    const at = Date.now();
    const note: StoredNote = { id, paragraph, quote: paragraph.split(' ').slice(1, 4).join(' '), source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level: 'idea', offered: [], at };
    await this.plugin.update(store.putCoaching(this.plugin.store as NoteStore, path, this.notes.get(path) as string, { id: `c${id}`, paragraph, sayback: 's', job: '', at, notes: [note] }, at));
    await rest();
  }
  shown = () => Object.keys((this.plugin.store as NoteStore).byPath).flatMap((p) => store.notesFor(this.plugin.store as NoteStore, p).map((n) => `${n.id} in ${p}`)).sort();
}
/** What `to` does not have yet, or has older. */
async function syncPlugin(from: PC, to: PC) {
  for (const [p, f] of from.disk) if ((to.disk.get(p)?.mtime ?? 0) < f.mtime) to.disk.set(p, f);
  await to.plugin?.saved.look();
  await rest();
}
async function syncNotes(from: PC, to: PC) {
  for (const [p, text] of from.notes) if (to.notes.get(p) !== text) to.put(p, text);
  for (const p of [...to.notes.keys()]) if (!from.notes.has(p)) to.put(p, null);
  await rest();
}
async function two(notes: Record<string, string>) {
  const [a, b] = [new PC(), new PC()];
  for (const pc of [a, b]) {
    for (const [p, text] of Object.entries(notes)) pc.notes.set(p, text);
    await pc.open();
  }
  return [a, b] as const;
}

test('a file without writing notes is renamed: those that another computer made under its old name go to it', async () => {
  for (const [from, to] of [['X.md', 'Y.md'], ['In', 'Done']] as const) {
    const was = from === 'In' ? 'In/X.md' : 'X.md';
    const [a, b] = await two({ [was]: A });
    await b.coach(was, A, 'n1');
    await a.rename(from, to);
    await syncPlugin(b, a);
    expect(a.shown()).toEqual([`n1 in ${from === 'In' ? 'Done/X.md' : 'Y.md'}`]);
  }
});

test('a folder is renamed: one move and one save for all its files, and a file that is not here yet does not go with it', async () => {
  const [a, b] = await two(Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`In/${i}.md`, `${A} Number ${i}.`])));
  b.notes.set('In/new.md', B);
  await b.open();
  await b.coach('In/new.md', B, 'n1');
  await syncPlugin(b, a);
  await a.coach('In/7.md', `${A} Number 7.`, 'n2');
  a.saves = 0;
  await a.rename('In', 'Done');
  expect([a.plugin.store.moved.length, a.saves, a.shown()]).toEqual([1, 1, ['n1 in In/new.md', 'n2 in Done/7.md']]);
});

test('many files are renamed at once: the saves do not grow with their number', async () => {
  const names = Array.from({ length: 100 }, (_, i) => `${i}.md`);
  const [a] = await two(Object.fromEntries(names.map((n) => [n, A])));
  await Promise.all(names.map((n) => a.rename(n, `to ${n}`)));
  expect([a.plugin.store.moved.length, a.saves < 4]).toEqual([100, true]);
});

test('the news of a rename comes before the file: what is coached under the old name goes with the file', async () => {
  const [a, b] = await two({ 'X.md': A });
  await a.rename('X.md', 'Y.md');
  await syncPlugin(a, b);
  await b.coach('X.md', A, 'n1');
  await syncPlugin(b, a);
  expect(a.shown()).toEqual(['n1 in Y.md']);
});

test('two files changed names on another computer: their notes change places here as the texts come', async () => {
  const [a, b] = await two({ 'X.md': A, 'Y.md': B });
  await b.coach('X.md', A, 'n1');
  for (const [from, to] of [['X.md', 't.md'], ['Y.md', 'X.md'], ['t.md', 'Y.md']] as const) await a.rename(from, to);
  await syncPlugin(a, b);
  expect(b.shown()).toEqual(['n1 in X.md']);
  await syncNotes(a, b);
  expect(b.shown()).toEqual(['n1 in Y.md']);
});

test('renamed, coached again and renamed back while the other computer looks on: what was replaced stays away on both', async () => {
  const [a, b] = await two({ 'X.md': A });
  await a.coach('X.md', A, 'n1');
  const sync = async () => {
    await syncNotes(a, b);
    await syncPlugin(a, b);
    await syncPlugin(b, a);
  };
  await sync();
  await a.rename('X.md', 'Y.md');
  await sync();
  await a.coach('Y.md', A, 'n2');
  await sync();
  await a.rename('Y.md', 'X.md');
  await sync();
  expect([a.shown(), b.shown()]).toEqual([['n2 in X.md'], ['n2 in X.md']]);
});

test('a setting typed while the settings of another computer come in: both changes stand', async () => {
  for (let wait = 0; wait < 40; wait++) {
    const [a, b] = await two({});
    b.plugin.settings.model = 'theirs';
    await b.plugin.saveSettings();
    for (const [p, f] of b.disk) a.disk.set(p, f);
    const look = a.plugin.saved.look();
    for (let i = 0; i < wait; i++) await null;
    a.plugin.settings.baseUrl = 'http://mine';
    await a.plugin.saveSettings();
    await look;
    await rest();
    expect([wait, a.plugin.settings.model, a.plugin.settings.baseUrl]).toEqual([wait, 'theirs', 'http://mine']);
  }
});

test('a home folder was copied to a second computer: what both write offline stays, and they take different names', async () => {
  const a = await new PC().open();
  a.notes.set('X.md', `${A}\n\n${B}`);
  await a.open();
  await a.coach('X.md', A, 'n0');
  const b = new PC(new Map(a.local));
  b.notes.set('X.md', a.notes.get('X.md') as string);
  for (const [p, f] of a.disk) b.disk.set(p, f);
  await a.open();
  await b.open();
  await a.coach('X.md', B, 'n1');
  await b.coach('X.md', B, 'n2');
  await syncPlugin(b, a);
  await syncPlugin(a, b);
  await syncPlugin(b, a);
  for (const pc of [a, b]) {
    pc.disk.delete(DATA);
    await pc.open();
  }
  const all = ['n0', 'n1', 'n2'].map((n) => `${n} in X.md`);
  expect([a.shown(), b.shown()]).toEqual([all, all]);
  expect(a.local.get('writing-better-computer')).not.toBe(b.local.get('writing-better-computer'));
});

const models = (...ids: string[]) => ({ status: 200, text: JSON.stringify({ data: ids.map((id) => ({ id })) }) });
const reply = (body: string) => ({ status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(body.includes('sayback') ? { sayback: 'S', job: '', claims: [] } : {}) } }] }) });
/** One note open, the real check, and what each server was asked to coach with. */
async function atServer(server: (url: string) => Promise<{ status: number; text: string }>) {
  const pc = new PC();
  pc.notes.set('N.md', `${A}\n\n${B}`);
  const { plugin } = await pc.open();
  delete plugin.recheck;
  plugin.openPanel = async () => {};
  plugin.followed = plugin.app.vault.getFileByPath('N.md');
  const asked: string[] = [];
  answer = async (r) => {
    if (!r.body) return server(r.url);
    asked.push(`${r.url} ${(JSON.parse(r.body) as { model: string }).model}`);
    return reply(r.body);
  };
  return { pc, plugin, asked };
}
const never = () => new Promise<never>(() => {});

test('the address is changed while the old server does not answer: the coaching that waits goes on at the new one at once', async () => {
  const { plugin, asked } = await atServer(async (url) => (url.startsWith('http://slow') ? never() : models('m')));
  plugin.settings = { ...plugin.settings, baseUrl: 'http://slow/v1', model: 'm' };
  const run = plugin.askAgain(A);
  await rest();
  expect(plugin.runState.running).toBe(true);
  plugin.settings.baseUrl = 'http://new/v1';
  await plugin.saveSettings();
  await run;
  expect(asked).toEqual(['http://new/v1/chat/completions m']);
  expect(plugin.missing).toBeNull();
});

test('Stop works while the server is checked, and nothing is sent after it', async () => {
  let late = (_: { status: number; text: string }) => {};
  const { plugin, asked } = await atServer(() => new Promise((done) => { late = done; }));
  plugin.settings.model = 'm';
  const run = plugin.askAgain(A);
  await rest();
  plugin.stop();
  await run;
  expect(plugin.runState).toMatchObject({ running: false, text: 'Stopped. No text was sent.' });
  late(models('x'));
  await rest();
  answer = async (r) => (r.body ? (asked.push(r.url), reply(r.body)) : models('x'));
  await plugin.useModel('x');
  expect(asked).toEqual([]);
});

test('read, changed at its beginning, read again with the button: one request, and the older line with the model that said it', async () => {
  const { pc, plugin, asked } = await atServer(async () => models('m', 'other'));
  plugin.settings.model = 'm';
  await plugin.askAgain(B);
  pc.put('N.md', `${A}\n\nHe said it twice. ${B}`);
  plugin.settings.model = 'other';
  await plugin.askAgain(B);
  const [c, ...more] = plugin.store.byPath['N.md'];
  expect([asked.length, more.length, c.paragraph, c.by, c.was.map((l: { says: string; by: string }) => [l.says, l.by])]).toEqual([2, 0, `He said it twice. ${B}`, 'other', [['S', 'm']]]);
});

test('the only model is another one: no text goes to it before the person takes it, then the coaching that was asked for goes on, once', async () => {
  const { plugin, asked } = await atServer(async () => models('my-cloud:latest'));
  await plugin.askAgain(A);
  expect(asked).toEqual([]);
  expect(plugin.missing).toMatchObject({ action: 'choose', choices: ['my-cloud:latest'] });
  await Promise.all([plugin.useModel('my-cloud:latest'), plugin.useModel('my-cloud:latest')]);
  expect(plugin.settings.model).toBe('my-cloud:latest');
  expect(asked).toEqual(['http://127.0.0.1:11434/v1/chat/completions my-cloud:latest']);
});

test('a model taken with no coaching asked for, or for another note, or after the check was good again: only saved', async () => {
  let ids = ['x', 'y'];
  const { plugin, asked } = await atServer(async () => models(...ids));
  await plugin.recheck();
  await plugin.useModel('x');
  ids = ['y', 'z'];
  await plugin.askAgain(A);
  plugin.followed = null;
  await plugin.useModel('y');
  plugin.followed = plugin.app.vault.getFileByPath('N.md');
  ids = ['z', 'w'];
  await plugin.askAgain(A);
  ids = ['y'];
  await plugin.recheck();
  await plugin.useModel('y');
  await rest();
  expect(asked).toEqual([]);
  expect(plugin.settings.model).toBe('y');
});

test('the paragraph is edited, then deleted, before the model is taken: the text as it is now, or none', async () => {
  const { pc, plugin, asked } = await atServer(async () => models('x', 'y'));
  let said = '';
  const at = answer;
  answer = async (r) => { said += r.body ?? ''; return at(r); };
  await plugin.askAgain(A);
  pc.notes.set('N.md', `${A} It rained.\n\n${B}`);
  await plugin.useModel('x');
  expect(said).toContain('It rained.');
  plugin.settings.model = 'gone';
  asked.length = 0;
  await plugin.askAgain(B);
  pc.notes.set('N.md', A);
  await plugin.useModel('y');
  expect(asked).toEqual([]);
  answer = async () => ({ status: 0, text: '' });
});

// ---------------------------------------------------------------------------
// The whole piece

const LONG = Array.from({ length: 20 }, (_, i) => `Part ${i + 10} tells of the harbour. ${'The men there worked all winter and said little about it. '.repeat(3)}Its mark is number ${i + 10}.`).join('\n\n');
/** Answers like a model that has one line for each part. `hold` can keep an answer back. */
async function reader(hold: (n: number) => Promise<void> | void = () => {}) {
  const at = await atServer(async () => models('m'));
  at.pc.notes.set('N.md', LONG);
  at.plugin.settings.model = 'm';
  at.plugin.followed.basename = 'N';
  let n = 0;
  const sent: string[] = [];
  answer = async (r) => {
    if (!r.body) return models('m');
    sent.push(r.body);
    await hold(++n);
    const { messages } = JSON.parse(r.body) as { messages: { content: string }[] };
    const text = messages.map((m) => m.content).join('\n');
    const says = { parts: [...text.matchAll(/^\[(\w\d)\] Part (\d+)/gm)].map((m) => ({ label: m[1], says: `harbour ${m[2]}`, person: 'none', tense: 'past' })), code: /request is (\w+)/.exec(text)?.[1] };
    return { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(says) } }] }) };
  };
  return { ...at, sent };
}
const readings = (pc: PC) => store.coachingsFor(pc.plugin.store as NoteStore, 'N.md').map((c) => c.piece?.parts.map((p) => p.says));
const LINES = Array.from({ length: 20 }, (_, i) => `harbour ${i + 10}`);

test('one press reads the piece and keeps a line for each part; it is there after a restart', async () => {
  const { pc, plugin, sent } = await reader();
  await plugin.catchUp(plugin.followed);
  const { line } = plugin.pieceOffer();
  expect(line).toMatch(/^Sends all \d+ words of this note to m at 127\.0\.0\.1:11434, in about \d+ requests\.$/);
  await plugin.readFile(plugin.followed);
  expect(plugin.runState).toMatchObject({ running: false, text: 'Read 20 parts.' });
  expect(readings(pc)).toEqual([LINES]);
  expect(line).toContain(`about ${sent.length} requests`);
  await pc.open();
  expect(readings(pc)).toEqual([LINES]);
});

test('Stop during a reply ends at once; the late reply changes nothing; the next press goes on from there', async () => {
  let free = () => {};
  const { pc, plugin, sent } = await reader((n) => (n === 2 ? new Promise((done) => { free = done; }) : undefined));
  const run = plugin.readFile(plugin.followed);
  for (let i = 0; i < 20 && sent.length < 2; i++) await rest();
  plugin.stop();
  await run;
  expect(plugin.runState.running).toBe(false);
  expect(plugin.runState.text).toMatch(/^Stopped\. Nothing new is shown\. \d+ of 20 parts read\./);
  free();
  await rest();
  expect([readings(pc), plugin.runState.running]).toEqual([[], false]);
  const before = sent.length;
  await plugin.readFile(plugin.followed);
  expect(readings(pc)).toEqual([LINES]);
  // The first request had the first parts, and its answer is not asked for again.
  expect(sent.slice(before).some((b) => b.includes('Part 10 tells'))).toBe(false);
});

test('what was read before the stop is not promised to be sent again; a piece that was read to its end is read anew', async () => {
  const { plugin, sent, pc } = await reader((n) => { if (n === 2) plugin.stop(); });
  await plugin.catchUp(plugin.followed);
  const line = () => plugin.pieceOffer().line as string;
  const [first] = [line()];
  await plugin.readFile(plugin.followed);
  expect(line()).toMatch(/^Sends 352 words of this note to m at \S+, in 1 request\. The other 528 words were read before\.$/);
  await plugin.readFile(plugin.followed);
  expect(line()).toBe(first ?? '');
  const before = sent.length;
  await plugin.readFile(plugin.followed);
  expect(sent.length - before).toBe(2);
  expect(readings(pc)).toEqual([LINES]);
});

test('Stop between the last answer and the saving: nothing is saved', async () => {
  const { plugin, pc } = await reader();
  const { textOf } = plugin;
  let n = 0;
  plugin.textOf = async (file: unknown) => { const text = await textOf.call(plugin, file); if (++n === 2) plugin.stop(); return text; };
  await plugin.readFile(plugin.followed);
  expect([readings(pc), plugin.runState.text.slice(0, 8)]).toEqual([[], 'Stopped.']);
});

test('Stop also ends a coaching of one paragraph at once', async () => {
  const { pc, plugin } = await atServer(async () => models('m'));
  plugin.settings.model = 'm';
  let late = (_: { status: number; text: string }) => {};
  answer = async (r) => (r.body ? new Promise((done) => { late = done; }) : models('m'));
  const run = plugin.askAgain(A);
  await rest();
  plugin.stop();
  await run;
  late(reply('sayback'));
  await rest();
  expect([plugin.runState.text, pc.shown(), Object.keys(plugin.store.byPath)]).toEqual(['Stopped after 0 of 1 paragraph.', [], []]);
});

const elsewhere = { baseUrl: 'http://127.0.0.1:9/v1', model: 'other', apiKey: 'k' };
for (const what of ['baseUrl', 'model', 'apiKey'] as const) {
  test(`a changed ${what} ends a reading at once: nothing more goes to the old one, and nothing says that a new start goes on from there`, async () => {
    const { pc, plugin, sent } = await reader(async (n) => {
      if (n !== 2) return;
      plugin.settings[what] = elsewhere[what];
      void plugin.saveSettings();
    });
    await plugin.readFile(plugin.followed);
    const { length } = sent;
    await rest();
    expect([length, sent.length, readings(pc)]).toEqual([2, 2, []]);
    expect(plugin.runState.text).toContain('Stopped: the server address, the model or the API key was changed.');
    expect(plugin.runState.text.includes('goes on from there')).toBe(what === 'apiKey');
  });
  test(`a changed ${what} ends a coaching of many paragraphs before the next request`, async () => {
    const { plugin, pc } = await atServer(async () => models('m'));
    pc.notes.set('N.md', LONG);
    plugin.settings.model = 'm';
    let n = 0;
    answer = async (r) => {
      if (!r.body) return models('m');
      if (++n === 3) {
        // The settings can change before anybody says so.
        plugin.settings[what] = elsewhere[what];
      }
      return reply('sayback');
    };
    await plugin.coach(plugin.followed, (await import('../src/paragraphs')).paragraphs(LONG), LONG, 0);
    await rest();
    expect([n, plugin.runState.running]).toEqual([3, false]);
    expect(plugin.runState.text).toContain('was changed');
  });
}

test('another computer changes the address during a reading: the same', async () => {
  const { plugin, sent } = await reader((n) => { if (n === 2) { plugin.readSettings = () => { plugin.settings = { ...plugin.settings, ...elsewhere }; }; plugin.changedOutside(); } });
  await plugin.readFile(plugin.followed);
  expect([sent.length, plugin.runState.text.startsWith('Stopped: the server address')]).toEqual([2, true]);
});

test('"all" is said only when it is all, and what is left out is counted', async () => {
  const { plugin, pc, sent } = await reader();
  const line = async (text: string) => { pc.notes.set('N.md', text); plugin.closed = null; plugin.piece = null; await plugin.catchUp(plugin.followed); return plugin.pieceOffer().line as string; };
  expect(await line(LONG)).toMatch(/^Sends all 880 words/);
  expect(await line(`${LONG}\n\n- one %%two\n  three%% four`)).toMatch(/^Sends 882 words of .* Not read and not sent: 1 comment \(2 words\)\.$/);
  expect(await line(`${LONG}\n\n%%\nnobody closes this`)).toMatch(/^Sends 880 words of .* Not read and not sent: 1 comment \(3 words\)\. On line 41 it is not clear what “%%” hides, so nothing after it is read\. /);
  await plugin.readFile(plugin.followed);
  expect(sent.join('')).not.toContain('nobody');
});

test('coaching sends no comment, of the paragraph or of the one before, and keeps the paragraph as it is in the note', async () => {
  const { plugin, pc } = await atServer(async () => models('m'));
  const text = `${A} %%ask Priya%% And so on.\n\n${B} <!-- she knows --> It took a year.\n\n%%${A} ${B}%%`;
  pc.notes.set('N.md', text);
  plugin.settings.model = 'm';
  const sent: string[] = [];
  answer = async (r) => { if (!r.body) return models('m'); sent.push(r.body); return reply('sayback'); };
  const all = (await import('../src/paragraphs')).paragraphs(text);
  await plugin.coach(plugin.followed, all.slice(0, 2), text, 0);
  expect(sent.length).toBe(2);
  expect(sent.join('')).not.toMatch(/Priya|knows/);
  expect(sent.join('')).toContain('It took a year');
  expect(plugin.store.byPath['N.md'].map((c: { paragraph: string }) => c.paragraph).sort()).toEqual(all.slice(0, 2).map((p) => p.text).sort());
  await plugin.askAgain(all[2]?.text);
  expect(sent.length).toBe(2);
});

test('the same sentence stands in one notice, however often it is said', async () => {
  const { plugin, pc } = await atServer(async () => models('m'));
  pc.notes.set('N.md', '# x');
  notices = [];
  for (let i = 0; i < 3; i++) await plugin.coachWholeNote();
  expect(notices).toHaveLength(1);
});

test('own cards: chosen, followed when their note is renamed, sent after each coaching as they are at that moment, and dropped', async () => {
  const { plugin, pc } = await atServer(async () => models('m'));
  plugin.settings.model = 'm';
  pc.notes.set('N.md', `${A}\n\n${B}`);
  pc.put('C.md', '# No cold\nLet somebody feel it.');
  await rest();
  const sent: string[] = [];
  answer = async (r) => {
    if (!r.body) return models('m');
    sent.push(r.body);
    if (!r.body.includes('"places"')) return reply('sayback');
    return { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ places: r.body.includes('very cold') ? [{ card: 'r1', quote: 'very cold', why: 'Nobody feels it.', holds: true }] : [] }) } }] }) };
  };
  const all = (await import('../src/paragraphs')).paragraphs(pc.notes.get('N.md') as string);
  const run = () => plugin.coach(plugin.followed, all.slice(0, 1), pc.notes.get('N.md'), 0);
  await run();
  expect([sent.length, plugin.cardsLine()]).toEqual([1, null]);
  await plugin.setCards('C.md');
  await rest();
  expect(plugin.cardsLine()).toMatchObject({ name: '1 card of yours in “C”', isHere: true });
  await pc.rename('C.md', 'My/Cards.md');
  expect([plugin.settings.cardsPath, plugin.cardsLine().name]).toEqual(['My/Cards.md', '1 card of yours in “Cards”']);
  await run();
  expect([sent.length, sent[1] === sent[0], sent[2]?.includes('Let somebody feel it.')]).toEqual([3, true, true]);
  expect(store.notesFor(plugin.store, 'N.md')).toMatchObject([{ quote: 'very cold', move: 'Let somebody feel it.', family: 'your card: No cold' }]);
  // The note went: the coaching goes on, and it says so.
  pc.put('My/Cards.md', null);
  await rest();
  expect(plugin.cardsLine()).toMatchObject({ isHere: false });
  await run();
  expect([sent.length, plugin.runState.text]).toEqual([4, '0 notes on 1 paragraph. Not checked against your cards: their note could not be read.']);
  await plugin.stopCards();
  expect(plugin.cardsLine()).toBeNull();
  await run();
  expect([sent.length, plugin.runState.text]).toEqual([5, '0 notes on 1 paragraph.']);
});

describe('cards that change in the middle of a run', () => {
  const at = (i: number) => `In place ${i} the kitchen was “cold” — and nobody had lit the stove… since the day before.`;
  const text = [1, 2, 3, 4].map(at).join('\r\n\r\n');
  /** `then` happens when the coach reads the third paragraph, or when the second check is under way. */
  async function changed(when: 'reading' | 'check', then: (plugin: any, pc: any) => unknown) {
    const { plugin, pc } = await atServer(async () => models('m'));
    plugin.settings.model = 'm';
    for (const [path, words] of [['N.md', text], ['C.md', '# Alpha\nx'], ['D.md', '# Beta\nx']] as const) pc.put(path, words);
    await rest();
    await plugin.setCards('C.md');
    const sent: { card: string; said: string | null }[] = [];
    let readings = 0;
    answer = async (r) => {
      if (!r.body) return models('m');
      const isCheck = r.body.includes('"places"');
      if (!isCheck) readings++;
      else sent.push({ card: /Alpha|Beta|Gamma/.exec(r.body)?.[0] ?? '', said: plugin.cardsLine() && `${plugin.cardsLine().name} ${plugin.cardsLine().line}` });
      if (when === 'reading' ? !isCheck && readings === 3 : isCheck && sent.length === 2) await then(plugin, pc);
      return isCheck ? { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"places":[]}' } }] }) } : reply('sayback');
    };
    const all = (await import('../src/paragraphs')).paragraphs(text);
    await plugin.coach(plugin.followed, all, text, 0);
    return { plugin, cards: sent.map((s) => s.card), sent, codes: plugin.store.byPath['N.md'].map((c: any) => c.cards !== undefined), says: plugin.runState.text as string };
  }
  test('stopped: no more of them leaves, and the last line says how many paragraphs were not checked', async () => {
    for (const when of ['reading', 'check'] as const) for (const stop of [(p: any) => p.stopCards(), async (p: any) => { p.settings.cardsPath = ''; }]) {
      const r = await changed(when, stop);
      expect([r.cards, r.codes, r.says]).toEqual([['Alpha', 'Alpha'], [true, true, false, false], '0 notes on 4 paragraphs. 2 paragraphs not checked against your cards: they were not in use then.']);
    }
  });
  test('stopped while their note is read: they do not leave', async () => {
    const r = await changed('reading', (p) => {
      const { vault } = p.app;
      const read = vault.read.bind(vault);
      vault.read = async (f: any) => {
        const words = await read(f);
        if (f.path === 'C.md') await p.stopCards();
        return words;
      };
    });
    expect(r.cards).toEqual(['Alpha', 'Alpha']);
  });
  test('another note chosen: its cards go, and the code of each Coaching is that of the cards that went', async () => {
    const r = await changed('reading', (p) => p.setCards('D.md'));
    expect(r.cards).toEqual(['Alpha', 'Alpha', 'Beta', 'Beta']);
    expect(r.sent[2]?.said).toContain('“D”');
    expect(new Set(r.plugin.store.byPath['N.md'].map((c: any) => c.cards)).size).toBe(2);
    expect(r.says).toBe('0 notes on 4 paragraphs. Your cards changed during this run, so 2 paragraphs were checked against older ones.');
  });
  test('their note deleted: nothing more goes, as the panel says', async () => {
    const r = await changed('reading', (_, pc) => pc.put('C.md', null));
    expect([r.cards, r.plugin.cardsLine().isHere, r.says]).toEqual([['Alpha', 'Alpha'], false, '0 notes on 4 paragraphs. 2 paragraphs not checked against your cards: their note could not be read.']);
  });
  test('a card more: the panel says so before it goes', async () => {
    const r = await changed('reading', (_, pc) => pc.notes.set('C.md', '# Gamma\nx\n# Beta\ny'));
    expect(r.cards).toEqual(['Alpha', 'Alpha', 'Gamma', 'Gamma']);
    expect(r.sent.map((s) => s.said?.slice(0, 7))).toEqual(['1 card ', '1 card ', '2 cards', '2 cards']);
  });
});

test('"I disagree" sends the sentence that the card shows, also when the first place was rewritten', async () => {
  const { plugin } = await atServer(async () => models('m'));
  const P1 = 'The kitchen was “cold” — and dark… Some boats lay there. ठंड थी, and a bit of rain fell on them.';
  const quotes = ['was “cold”', 'Some boats', 'a bit of rain'];
  const [first, ...others] = quotes.map((quote, i) => ({ quote, why: `Why ${i}.` }));
  const note = { id: 'n', paragraph: P1, at: 1, source: 'own', quote: first?.quote ?? '', diagnosis: 'Why 0.', move: 'Say how many.', check: '', claim: 'c', family: 'your card: x', level: 'line', offered: [], also: others };
  const { groupsFor } = await import('../src/marks');
  const c = { id: 'c', paragraph: P1, sayback: '', job: '', at: 1, notes: [note] };
  let doc = P1;
  for (const [i, now] of [[0, 'had “ice”'], [1, 'Nine boats'], [2, 'rain']] as const) {
    const lead = groupsFor([c as never], doc)[0]?.notes[0]?.places?.[0];
    const { asked } = plugin.askedOf(note, doc);
    expect([asked.quote, asked.diagnosis.startsWith(`Why ${i}.`)]).toEqual([quotes[i], true]);
    expect([lead?.quote, lead?.why]).toEqual([quotes[i], `Why ${i}.`]);
    doc = doc.replace(quotes[i] ?? '', now);
  }
  expect(typeof plugin.askedOf(note, doc)).toBe('string');
});

test('the note with the own cards is known on the other computer, and a change of the server there does not undo it', async () => {
  const [a, b] = await two({ 'C.md': '# x', 'N.md': A });
  await a.plugin.setCards('C.md');
  b.plugin.settings.model = 'other';
  await b.plugin.saveSettings();
  for (let i = 0; i < 2; i++) { await syncPlugin(a, b); await syncPlugin(b, a); }
  for (const pc of [a, b]) expect([pc.plugin.settings.cardsPath, pc.plugin.settings.model]).toEqual(['C.md', 'other']);
  await a.rename('C.md', 'D.md');
  await syncNotes(a, b);
  await syncPlugin(a, b);
  expect(b.plugin.cardsLine()).toMatchObject({ name: '1 card of yours in “D”' });
});

test('"Coach this note" does each paragraph that is not hidden, and says how many it did not do, and why', async () => {
  const { plugin, pc } = await atServer(async () => models('m'));
  plugin.settings.model = 'm';
  const file = plugin.followed;
  plugin.editor = () => ({ file });
  const sent: string[] = [];
  answer = async (r) => { if (!r.body) return models('m'); sent.push(r.body); return reply('sayback'); };
  const C = 'She counted the crates again that evening and wrote the number of them on her sleeve.';
  const D = 'Nobody in the town would say aloud what the letter had been about, not even then.';
  const coach = async (text: string) => { sent.length = 0; pc.notes.set('N.md', text); plugin.closed = null; await plugin.coachWholeNote(); return [sent.length, plugin.runState.text]; };
  expect(await coach(`${A}\n\n| a | b |\n|---|---|\n| c | 5 %%x%% |\n\n${B}\n\nWe were 100%% sure.\n\nHe %%${A}%% ran.\n\n${C}`)).toEqual([3, '0 notes on 3 paragraphs. Not coached: 1 paragraph too short without its comments.']);
  expect(await coach(`${D}\n\nSo %%ask Ann\n\n${A} %%\n\n%%\n${B}\n%%\n\n${C}`)).toEqual([1, '0 notes on 1 paragraph. 1 already coached, skipped. Not coached: 2 paragraphs in a comment.']);
  expect(await coach(`${D} So.\n\nSo %%ask Ann\n\n${A}\n\n${B}`)).toEqual([1, '0 notes on 1 paragraph. Not coached: 2 paragraphs, because on line 3 it is not clear what “%%” hides. Close the mark there, or take it out.']);
});

test('the box with the text that goes shows the text as it is now, also when it changes while the box is open', async () => {
  const { plugin, pc } = await reader();
  await plugin.catchUp(plugin.followed);
  plugin.showSent();
  const { now } = plugin.sentText;
  const before = now();
  expect([before.no, before.requests.join('').includes('FROMPHONE'), now() === before]).toEqual(['', false, true]);
  pc.notes.set('N.md', `${LONG}\n\nFROMPHONE ${A}`);
  plugin.closed = null;
  // The closed note is still being read.
  expect(now()).toBe(before);
  await rest();
  expect(now().mark).not.toBe(before.mark);
  expect(now().requests.join('')).toContain('FROMPHONE');
  pc.notes.set('N.md', A);
  plugin.closed = null;
  now();
  await rest();
  expect([now().requests, now().no]).toEqual([[], expect.stringContaining('it needs at least 150')]);
});

test('while the person types, the panel keeps the last count; at a pause it counts again, and a press always counts first', async () => {
  const { pc, plugin } = await reader();
  await plugin.catchUp(plugin.followed);
  const type = async (text: string) => { pc.notes.set('N.md', text); plugin.closed = null; await plugin.catchUp(plugin.followed); return plugin.pieceOffer().line as string; };
  const words = (line: string) => /all (\d+) words/.exec(line)?.[1];
  const first = plugin.pieceOffer().line as string;
  expect(words(await type(`${LONG} One two three.`))).toBe(words(first));
  await new Promise((r) => setTimeout(r, 650));
  expect(Number(words(plugin.pieceOffer().line))).toBe(Number(words(first)) + 3);
  await type('Too short now.');
  await plugin.readFile(plugin.followed);
  expect(readings(pc)).toEqual([]);
});

test('two presses at the same moment are one reading', async () => {
  const { pc, plugin, sent } = await reader();
  await Promise.all([plugin.readFile(plugin.followed), plugin.readFile(plugin.followed), plugin.askAgain('Part 10')]);
  expect(readings(pc)).toEqual([LINES]);
  expect(sent.filter((b) => b.includes('Part 10 tells')).length).toBe(1);
});

test('the writer changes the text while it is read: the lines stay, and the panel can tell that the text is another one', async () => {
  const { pc, plugin } = await reader((n) => { if (n === 2) pc.notes.set('N.md', LONG.replace('Part 29 tells', 'All ends')); });
  await plugin.readFile(plugin.followed);
  expect(readings(pc)).toEqual([LINES]);
  plugin.closed = null;
  await plugin.catchUp(plugin.followed);
  const [c] = store.coachingsFor(plugin.store as NoteStore, 'N.md');
  expect(c?.piece?.mark).not.toBe(plugin.pieceIn('N.md', pc.notes.get('N.md')).mark);
});

test('the note is renamed while it is read: the reading goes with it. It is deleted: nothing is kept', async () => {
  const one = await reader(async (n) => { if (n === 2) await one.pc.rename('N.md', 'M.md'); });
  await one.plugin.readFile(one.plugin.followed);
  expect(Object.keys(one.plugin.store.byPath)).toEqual(['M.md']);
  const two = await reader((n) => { if (n === 2) two.pc.put('N.md', null); });
  await two.plugin.readFile(two.plugin.followed);
  expect(Object.keys(two.plugin.store.byPath)).toEqual([]);
  expect(two.plugin.runState).toMatchObject({ running: false, text: 'Stopped: the note was deleted.' });
});

test('50,000 words are refused with the limit, 5,000 are read, and a short note is refused; nothing is sent of what is refused', async () => {
  const words = (n: number) => Array.from({ length: n / 50 }, (_, i) => `Part ${i} ${'of the harbour and '.repeat(12)}`.trim()).join('\n\n');
  const { pc, plugin, sent } = await reader();
  const told: string[] = [];
  for (const [n, isRead] of [[100, false], [5000, true], [50_000, false]] as const) {
    pc.notes.set('N.md', words(n));
    plugin.piece = null;
    sent.length = 0;
    plugin.closed = null;
    await plugin.catchUp(plugin.followed);
    told.push(plugin.pieceOffer().line);
    await plugin.readFile(plugin.followed);
    expect([n, sent.length > 0]).toEqual([n, isRead]);
  }
  expect(told[0]).toContain('needs at least 150');
  expect(told[2]).toMatch(/too long to read as one piece\. It has 50,000 words, and the most is about 1\d,\d00 words/);
});

// ---------------------------------------------------------------------------
// The writer argues with a note

const NOT_SO = { claim: 'c', quote: 'The harbour was quiet', writer: 'right', note: 'fails', reason: 'The men are there in the same line, so a reader sees them.' };
/** A coached note, and a server that answers `says` after `hold`. */
async function arguing(says: unknown = NOT_SO, hold: () => Promise<void> | void = () => {}, text = `%%ask Asha%%\n\n${B}\n\n${A}`) {
  const at = await atServer(async () => models('m'));
  at.pc.notes.set('N.md', text);
  at.plugin.settings.model = 'm';
  at.plugin.followed.basename = 'N';
  await at.pc.coach('N.md', A, 'n1');
  const sent: string[] = [];
  answer = async (r) => {
    if (!r.body) return models('m');
    sent.push(r.body);
    await hold();
    return typeof says === 'number' ? { status: says, text: 'no' } : { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(says) } }] }) };
  };
  const say = (words: string) => { at.plugin.setArgument('n1', { words, isOpen: true, says: '' }); };
  const edit = async (paragraph: string) => { at.pc.notes.set('N.md', `${B}\n\n${paragraph}`); at.plugin.closed = null; await at.plugin.catchUp(at.plugin.followed); };
  const [n] = store.notesFor(at.plugin.store as NoteStore, 'N.md');
  await at.plugin.catchUp(at.plugin.followed);
  return { ...at, sent, say, edit, n: n as StoredNote, state: () => at.plugin.argumentOn(store.notesFor(at.plugin.store as NoteStore, 'N.md')[0] ?? n) };
}
const objections = (pc: PC) => (pc.plugin.store as NoteStore).objections?.map((o) => [o.note, o.words, o.verdict]);

test('one press sends one request with the words, the note and the text without its comments, and says so before', async () => {
  const { pc, plugin, sent, say, state } = await arguing();
  say('  The men are right there.  ');
  expect(state().line).toBe('Sends your words, this note, its paragraph as it is now and the paragraph before it to m at 127.0.0.1:11434, in 1 request. Comments are left out.');
  await plugin.argue('n1');
  expect(sent).toHaveLength(1);
  const { messages } = JSON.parse(sent[0] ?? '') as { messages: { content: string }[] };
  const user = messages.at(-1)?.content ?? '';
  for (const part of [A, B, 'The men are right there.', '"says":"d"']) expect(user).toContain(part);
  expect(user).not.toContain('Asha');
  expect(objections(pc)).toEqual([['n1', 'The men are right there.', 'withdrawn']]);
  expect(state()).toMatchObject({ draft: '', isOpen: false, isRunning: false, changed: '', isDead: false });
  await pc.open();
  expect(objections(pc)).toEqual([['n1', 'The men are right there.', 'withdrawn']]);
});

test('nothing goes without words, with too many, or when the paragraph can be in a comment', async () => {
  const { plugin, sent, say, state } = await arguing();
  for (const [words, says] of [[' \n', /^Write what/], ['x'.repeat(1501), /1 character too long/]] as const) {
    say(words);
    await plugin.argue('n1');
    expect(state().says).toMatch(says);
    expect(state().draft).toBe(words);
  }
  const hidden = await arguing(NOT_SO, () => {}, `%% open\n\n${A}`);
  hidden.say('No.');
  expect(hidden.state().line).toMatch(/^This paragraph was not sent/);
  await hidden.plugin.argue('n1');
  expect([sent.length, hidden.sent.length]).toEqual([0, 0]);
});

for (const [name, says] of [['an error', 500], ['a refused key', 401], ['another shape', { quote: 'x' }], ['a quote that is not there', { ...NOT_SO, quote: 'The moon was green' }]] as const) {
  test(`${name}: the note stays, the words stay, and one request went`, async () => {
    const { pc, plugin, sent, say, state } = await arguing(says);
    say('No.');
    await plugin.argue('n1');
    expect([objections(pc), sent.length, state().draft, state().isOpen]).toEqual([undefined, 1, 'No.', true]);
    expect(state().says).toMatch(/Your words are still here\.$/);
  });
}

test('Stop ends it at once, and the late answer is not used', async () => {
  let free = () => {};
  const { pc, plugin, sent, say, state } = await arguing(NOT_SO, () => new Promise((done) => { free = done; }));
  say('No.');
  const run = plugin.argue('n1');
  // A second press at the same moment sends nothing.
  await plugin.argue('n1');
  for (let i = 0; i < 20 && !sent.length; i++) await rest();
  expect(state().isRunning).toBe(true);
  plugin.stop();
  await run;
  expect(state()).toMatchObject({ isRunning: false, draft: 'No.', says: expect.stringMatching(/^Stopped\. The answer will not be used/) as string });
  free();
  await rest();
  expect([objections(pc), sent.length]).toEqual([undefined, 1]);
});

test('the paragraph changes while the model reads: the answer says that it is about the older words', async () => {
  let free = () => {};
  const { pc, plugin, sent, say, state } = await arguing({ ...NOT_SO, note: 'holds' }, () => new Promise((done) => { free = done; }));
  say('No.');
  const run = plugin.argue('n1');
  for (let i = 0; i < 20 && !sent.length; i++) await rest();
  pc.put('N.md', `${B}\n\n${A} Then it rained.`);
  free();
  await run;
  plugin.closed = null;
  await plugin.catchUp(plugin.followed);
  expect(state()).toMatchObject({ changed: expect.stringMatching(/^The paragraph has changed since/) as string, objection: { verdict: 'stands' } });
});

const HARD = A.replace('The harbour was quiet', 'It was so quiet');

test('the quoted words are edited while the field is open: the words stay, and the line says why nothing can go', async () => {
  const { plugin, sent, say, state, edit } = await arguing({ ...NOT_SO, quote: 'the men' });
  say('Not sent yet.');
  await edit(HARD);
  expect(state()).toMatchObject({ draft: 'Not sent yet.', isOpen: true, isDead: true, line: expect.stringMatching(/not in the text any more.*Your words stay here/) as string });
  await plugin.argue('n1');
  expect(sent).toEqual([]);
  await edit(A);
  expect(state()).toMatchObject({ draft: 'Not sent yet.', isDead: false });
});

test('the quoted words go while the model reads: the answer is kept, and says that it is about the older text', async () => {
  let free = () => {};
  const { plugin, sent, say, state, edit } = await arguing({ ...NOT_SO, note: 'holds' }, () => new Promise((done) => { free = done; }));
  say('No.');
  const run = plugin.argue('n1');
  for (let i = 0; i < 20 && !sent.length; i++) await rest();
  await edit(HARD);
  free();
  await run;
  expect(state()).toMatchObject({ isDead: true, changed: expect.stringMatching(/not in the text any more/) as string, objection: { verdict: 'stands' } });
  expect(plugin.runState.text).toMatch(/keeps the note\. The words of that note are not in the text any more\.$/);
});

test('coached again, the words that were typed are still shown; sent away by the writer, they go and come back with the note', async () => {
  const { pc, plugin, say } = await arguing();
  const left = () => plugin.leftWords().map((n: StoredNote) => n.id);
  say('Not sent yet.');
  await pc.coach('N.md', A, 'n2');
  expect(left()).toEqual(['n1']);
  await plugin.undo();
  expect(left()).toEqual([]);
  await plugin.dismiss('n1');
  expect(left()).toEqual([]);
  await plugin.undo();
  expect(plugin.arguments.get('n1').words).toBe('Not sent yet.');
});

test('put back after "Say more": the words that were sent and the words typed since are both in the field', async () => {
  const { plugin, say, state } = await arguing();
  say('First.');
  await plugin.argue('n1');
  say('Second.');
  await plugin.removeArgument('n1');
  expect(state().draft).toBe('First.\n\nSecond.');
});

test('taken away, the words are in the field again and not in the file of the next start', async () => {
  const { pc, plugin, say, state } = await arguing();
  say('Asha would not say so.');
  await plugin.argue('n1');
  await plugin.removeArgument('n1');
  expect(state()).toMatchObject({ objection: null, draft: 'Asha would not say so.' });
  await pc.open();
  expect([...pc.disk.values()].filter((f) => f.text.includes('Asha would not'))).toEqual([]);
});

test('no model is there: nothing goes, and it does not go by itself to a model that is chosen later', async () => {
  const { plugin, sent, say, state } = await arguing();
  answer = async (r) => { if (r.body) sent.push(r.body); return models('other'); };
  say('No.');
  await plugin.argue('n1');
  expect(state()).toMatchObject({ draft: 'No.', says: expect.stringMatching(/^Not sent/) as string });
  await plugin.useModel('other');
  expect(sent).toEqual([]);
});

test('what one computer said comes to the other, and the later one counts on both', async () => {
  const [a, b] = await two({ 'N.md': A });
  await a.coach('N.md', A, 'n1');
  await syncPlugin(a, b);
  const put = async (pc: PC, words: string) => pc.plugin.update(store.putObjection(pc.plugin.store as NoteStore, { note: 'n1', words, at: Date.now(), by: 'm', about: 'x', verdict: 'stands', writer: 'wrong', quote: 'q', reason: 'r' }));
  await put(a, 'first');
  await put(b, 'second');
  await syncPlugin(a, b);
  await syncPlugin(b, a);
  expect([objections(a), objections(b)]).toEqual([[['n1', 'second', 'stands']], [['n1', 'second', 'stands']]]);
});

/** What is in the panel, and what is in a note. */
const inPanel = { matches: () => false, closest: (sel: string) => (sel === '.wb-panel' ? {} : null) };
const inNote = { matches: () => false, closest: () => null };
/** True if the key got through to the element. */
function strike(plugin: Record<string, any>, key: string, target: unknown, { repeat = false, win = window as unknown } = {}): boolean {
  let passes = true;
  const e = { key, code: key, repeat, target, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopImmediatePropagation() { passes = false; } };
  for (const [where, type, act] of plugin.listeners) if (where === win && type === 'keydown') act(e);
  return passes;
}

test('one press that went from the panel to the note does not type there', async () => {
  const { plugin } = await new PC().open();
  expect(strike(plugin, 'Enter', inPanel)).toBe(true);
  expect(strike(plugin, 'Enter', inNote, { repeat: true })).toBe(false);
  expect(strike(plugin, 'a', inNote)).toBe(true);
});

for (const id of ['coach-paragraph', 'coach-note', 'read-piece', 'next-note', 'previous-note', 'stop', 'undo-removal', 'open-panel', 'use-cards', 'stop-cards']) {
  test(`the press that ran the command ${id} does not type in the note`, async () => {
    const pc = await new PC().open();
    const { plugin } = pc;
    if (id === 'undo-removal') plugin.removal = () => ({});
    if (id === 'stop-cards') plugin.settings.cardsPath = 'C.md';
    if (id === 'stop') plugin.runState = { ...plugin.runState, running: true };
    for (const act of ['coachAtCursor', 'coachWholeNote', 'readWholePiece', 'step', 'undo', 'stop', 'openPanel', 'useCards', 'stopCards']) plugin[act] = async () => {};
    // Obsidian runs a hotkey, or a line of its palette, before the plugin hears the key.
    plugin.commands.get(id)();
    strike(plugin, 'Enter', inNote);
    expect(strike(plugin, 'Enter', inNote, { repeat: true })).toBe(false);
  });
}

test('a line of the menu of the editor is guarded as a command is', async () => {
  const pc = await new PC().open();
  const { plugin } = pc;
  const lines: (() => void)[] = [];
  const item: any = new Proxy({}, { get: (_, name) => (f: () => void) => { if (name === 'onClick') lines.push(f); return item; } });
  pc.on.get('editor-menu')?.({ addItem: (f: (i: unknown) => void) => f(item) });
  expect(lines.length).toBe(3);
  for (const act of ['coachAtCursor', 'coachWholeNote', 'readWholePiece']) plugin[act] = async () => {};
  for (const line of lines) {
    await rest();
    await new Promise((done) => setTimeout(done, 2));
    strike(plugin, 'x', inNote);
    line();
    strike(plugin, 'Enter', inNote);
    expect(strike(plugin, 'Enter', inNote, { repeat: true })).toBe(false);
  }
});

test('the guard is in each window: one that was open before, and one that opens later', async () => {
  const [before, later] = [{}, {}];
  const pc = new PC();
  pc.leaves = [{ getContainer: () => ({ win: before }) }];
  const { plugin } = await pc.open();
  pc.on.get('window-open')?.({}, later);
  for (const [win, key] of [[before, 'Enter'], [later, 'Delete']] as const) {
    strike(plugin, key, inPanel, { win });
    // The note is in the main window.
    expect(strike(plugin, key, inNote, { repeat: true })).toBe(false);
  }
});

test('a server address or a model in data.json that is no text does not stop the start, and stays in the file', async () => {
  for (const wrong of [{ baseUrl: 7 }, { model: 7 }, { baseUrl: null, model: ['x'] }]) {
    const pc = new PC();
    const settings = { baseUrl: 'http://mine/v1', model: 'mine', ...wrong };
    pc.disk.set(DATA, { text: JSON.stringify({ settings, store: { byPath: {}, outcomes: [] } }), mtime: 1 });
    const { plugin } = await pc.open();
    expect(plugin.where()).toBe(`${'model' in wrong ? 'gemma3:4b' : 'mine'} at ${'baseUrl' in wrong ? '127.0.0.1:11434' : 'mine'}`);
    expect(JSON.parse(pc.disk.get(DATA)?.text ?? '').settings).toMatchObject(settings);
  }
});
