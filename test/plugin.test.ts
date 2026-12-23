// The whole plugin on two computers, with a vault in memory and a sync tool
// that carries files, not renames. Only what `obsidian` gives is a stand-in.
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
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
  addCommand() {}
  addSettingTab() {}
  registerInterval() {}
  registerDomEvent() {}
  registerEvent() {}
  async saveData(d: unknown) {
    await (this.app as { vault: { adapter: { write(p: string, t: string): Promise<void> } } }).vault.adapter.write(`${this.manifest.dir}/data.json`, JSON.stringify(d));
  }
}
class Nothing { update() {} }
/** What a server says; a test puts its own here. */
let answer: (r: { url: string; body?: string }) => Promise<{ status: number; text: string }> = async () => ({ status: 0, text: '' });
void mock.module('obsidian', () => ({ TFile, TFolder, Plugin, Notice: Nothing, MarkdownView: class {}, ItemView: Nothing, PluginSettingTab: Nothing, Menu: Nothing, setIcon() {}, FileSystemAdapter: class {}, requestUrl: (r: { url: string; body?: string }) => answer(r), editorInfoField: {} }));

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
  private on = new Map<string, (...a: unknown[]) => void>();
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
      workspace: { on() {}, onLayoutReady: (f: () => void) => f(), getActiveViewOfType: () => null, getLeavesOfType: () => [], getMostRecentLeaf: () => null },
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
  expect(plugin.runState).toMatchObject({ running: false, stopping: false, text: 'Stopped. No text was sent.' });
  late(models('x'));
  await rest();
  answer = async (r) => (r.body ? (asked.push(r.url), reply(r.body)) : models('x'));
  await plugin.useModel('x');
  expect(asked).toEqual([]);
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
