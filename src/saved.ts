// Where the store lives on disk, and who else writes there.
//
//   data.json               settings and the whole store. Obsidian Sync carries
//                           only this file of a plugin's data, and 0.3.0 reads
//                           it. Every computer writes it, so a sync tool can
//                           replace it with an older one at any time.
//   notes-<computer>-<n>.jsonl  what this computer knows, one change to a line.
//                           Only this computer writes it, so nobody can replace
//                           it, and a crash can only cost its last line. Other
//                           computers read it when a sync tool brings it. Each
//                           start begins a new one with its first change, and
//                           now and then all of them become one, and always
//                           when the writer had something forgotten.
//
// Two computers can have one name: a home folder was copied to the second one.
// As each start has a file of its own, none is written by both. A file with
// our name that we did not make tells of the other, and we take a new name.
// All of it is merged when Obsidian starts and whenever a file changed. So
// whichever data.json came last, what the others held comes back. Nothing here
// asks who wrote a file: dates and sizes cannot prove that, and to merge a
// file of our own changes nothing.
//
// A file that cannot be read is copied under a name that says so before
// anything is written in its place. If it cannot be copied, it is left alone.

import type { DataAdapter } from 'obsidian';
import { Clock, heldIn, merge, mergeUnstamped, missingFrom, stamp } from './merge';
import type { Held } from './merge';
import { changeSettings, heldBeside, joinSettings, lacksSettings, plainSettings, writeSettings } from './setting-merge';
import type { Dated, Settings } from './setting-merge';
import { OUTCOME_LIMIT, countNotes, emptyStore, forgetAsides, readStore, tidy } from './store';
import type { NoteStore } from './store';
import { FORGOTTEN } from './traces';

type Disk = Pick<DataAdapter, 'read' | 'write' | 'append' | 'copy' | 'stat' | 'list' | 'remove'>;

/** What the writer must know about the files. */
export type Trouble =
  /** Could not be read. A copy is kept at `path`. `found` notes are there, from all the files together. */
  | { kind: 'damaged'; path: string; name: string; part: boolean; settingsLost: boolean; found: number }
  /** Cannot be opened or copied, so it is not written either. */
  | { kind: 'locked'; path: string; reason: string }
  | { kind: 'unsaved'; path: string; reason: string };

export interface SavedHost {
  disk: Disk;
  /** The plugin's folder. */
  dir: string;
  /** The name of this computer, in letters and digits. */
  computer: string;
  /** The files it made, as `onFiles` told them. Absent if that is not known: then all with its name are its own. */
  files?: string[];
  onFiles?(computer: string, files: string[]): void;
  /** Obsidian's saveData. It keeps quiet when it fails. */
  saveData(data: unknown): Promise<void>;
  /** Files changed outside: the store or the settings are not what they were. */
  onOutside(): void;
  onTrouble(): void;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

type Read =
  | { kind: 'none' }
  | { kind: 'data'; raw: Record<string, unknown> }
  | { kind: 'damaged' }
  | { kind: 'locked'; reason: string };

/** A sync tool can be halfway through writing a file. Look again after these times before calling it damaged. */
const RETRY_MS = [100, 400, 1500];
/** The own file is written anew when it is this much longer than what it says. */
const SPARE_BYTES = 65_536;
/** So many files of its own become one at the next start. */
const OWN_FILES = 8;
/** How a file begins that says all at once. The others that it replaces go only when it is whole. */
const ALL = '{"all":';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export const newComputer = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join('');

export class Saved {
  store: NoteStore = emptyStore();
  troubles: Trouble[] = [];
  private dated: Dated = {};
  /** The name of this computer. It can change: see above. */
  computer: string;
  private clock: Clock;
  private readonly now: () => number;
  private readonly dataPath: string;
  /** Changes that are not in the own file yet. */
  private pending: { store?: NoteStore; settings?: Settings }[] = [];
  private ownPath: string | null = null;
  /** The files that this computer made. */
  private made = new Set<string>();
  /** data.json was read, and its settings with it, if there are any. */
  private hasReadSettings = false;
  /** data.json lacks something. */
  private dirty = false;
  /** How each file looked when it was last read or written here. */
  private seen = new Map<string, string>();
  /** data.json was saved here and not read since. Another program can have written it in the same moment. */
  private isUnproven = false;
  private queue: Promise<unknown> = Promise.resolve();
  private isClosed = false;
  /** Up to when the own files were cleared of what the writer had forgotten: the stamp of that. */
  private clearedOf: string | undefined;
  /** Damaged files of this turn. What to say of them is known when all files are read. */
  private damaged: { path: string; name: string; part: boolean; hadSettings: boolean }[] = [];

  constructor(private readonly host: SavedHost) {
    this.now = host.now ?? Date.now;
    this.computer = host.computer;
    this.clock = new Clock(host.computer, this.now);
    this.dataPath = `${host.dir}/data.json`;
  }

  get settings(): Settings {
    return plainSettings(this.dated);
  }

  /** Read all there is. Afterwards `store` and `settings` are ready. */
  open(): Promise<void> {
    return this.inTurn(async () => {
      this.made = new Set(this.host.files ?? await this.ownFiles());
      await this.checkName();
      const own = await this.readOwn();
      this.store = own.store;
      this.dated = own.dated;
      this.clock.see(this.store);
      await this.readOthers();
      const knew = missingFrom(emptyStore(), this.store) !== null || Object.keys(this.dated).length > 0;
      if (await this.takeData() === 'none' && knew) this.dirty = true;
      this.tellDamaged();
      this.store = tidy(this.store, this.now());
      this.pending = [];
      this.note(missingFrom(own.store, this.store));
      if (this.dated !== own.dated) this.pending.push({ settings: writeSettings(this.dated) });
      this.clearedOf = own.store.gone[FORGOTTEN];
      if (own.isStale) await this.rewriteOwn(own.files, own.unread);
      await this.write();
    });
  }

  /** The writer changed the store. It is in memory at once; `flush` waits for the disk. */
  update(next: NoteStore): void {
    const { store, change } = stamp(this.store, next, this.clock, OUTCOME_LIMIT);
    this.store = store;
    this.note(change);
    if (change) this.dirty = true;
  }

  /** The person changed these settings. The others need not be named. */
  updateSettings(changes: Settings): void {
    const next = changeSettings(this.dated, changes, this.clock);
    if (next === this.dated) return;
    this.dated = next;
    this.pending.push({ settings: writeSettings(next) });
    this.dirty = true;
  }

  flush(): Promise<void> {
    return this.inTurn(() => this.write());
  }

  /** The plugin is turned off. Obsidian can still report a file to it, but it is not its turn any more. */
  close(): void {
    this.isClosed = true;
  }

  /** Read what changed on disk since the last look, and save what could not be saved before. */
  look(): Promise<void> {
    return this.inTurn(async () => {
      if (this.isClosed) return;
      await this.checkName();
      await this.takeOutside(async () => {
        await this.retryOwn();
        await this.readOthers();
        if (this.isUnproven) this.seen.delete(this.dataPath);
        await this.takeData();
      });
      const store = tidy(this.store, this.now());
      if (store !== this.store) this.dirty = true;
      this.store = store;
      await this.write();
    });
  }

  private async takeOutside<T>(job: () => Promise<T>): Promise<T> {
    const { store, dated } = this;
    const result = await job();
    this.tellDamaged();
    if (this.store !== store || this.dated !== dated) this.host.onOutside();
    return result;
  }

  private inTurn(job: () => Promise<void>): Promise<void> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }

  private note(change: NoteStore | null): void {
    if (change) this.pending.push({ store: change });
  }

  private take(theirs: NoteStore, unstamped = false, held?: Held): void {
    this.clock.see(theirs);
    if (held) this.clock.seeStamp(held.at);
    const next = tidy(unstamped ? mergeUnstamped(this.store, theirs, held) : merge(this.store, theirs), this.now());
    const change = missingFrom(this.store, next);
    if (!change) return;
    this.store = next;
    this.note(change);
  }

  private takeSettings(raw: Settings): void {
    const next = joinSettings(this.dated, raw, this.clock);
    if (next === this.dated) return;
    this.dated = next;
    this.pending.push({ settings: writeSettings(next) });
  }

  private trouble(t: Trouble): void {
    const others = this.troubles.filter((o) => o.kind !== t.kind || o.path !== t.path);
    if (others.length < this.troubles.length) return;
    this.troubles = [...others, t];
    this.host.onTrouble();
  }

  private clear(kind: Trouble['kind'], path: string): void {
    const others = this.troubles.filter((o) => o.kind !== kind || o.path !== path);
    if (others.length === this.troubles.length) return;
    this.troubles = others;
    this.host.onTrouble();
  }

  private tellDamaged(): void {
    const found = countNotes(this.store);
    const hasSettings = Object.keys(this.dated).length > 0;
    const damaged = this.damaged;
    this.damaged = [];
    for (const { hadSettings, ...d } of damaged) this.trouble({ kind: 'damaged', ...d, settingsLost: hadSettings && !hasSettings && !this.hasReadSettings, found });
  }

  /** The writer has read about a damaged file. */
  dismissTrouble(path: string): void {
    this.clear('damaged', path);
  }

  // -------------------------------------------------------------------------
  // data.json

  private async lookOf(path: string): Promise<string> {
    const s = await this.host.disk.stat(path).catch(() => null);
    return s ? `${s.mtime}:${s.size}` : '';
  }

  /** Read or written as it looks now. Some disks keep whole seconds, and two files of one second can look the same: read those again. */
  private remember(path: string, look: string): void {
    if (Number(look.split(':')[0]) % 1000) this.seen.set(path, look);
    else this.seen.delete(path);
  }

  private async read(path: string): Promise<Read> {
    try {
      const text = await this.host.disk.read(path);
      const raw: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      return isObject(raw) ? { kind: 'data', raw } : { kind: 'damaged' };
    } catch (e) {
      if (e instanceof SyntaxError) return { kind: 'damaged' };
      return await this.lookOf(path) === '' ? { kind: 'none' } : { kind: 'locked', reason: reasonOf(e) };
    }
  }

  /** Take in data.json, if it is not as it was last seen. */
  private async takeData(): Promise<'none' | 'same' | 'taken' | 'refused'> {
    let look = await this.lookOf(this.dataPath);
    if (look !== '' && look === this.seen.get(this.dataPath)) return 'same';
    let got: Read = look === '' ? { kind: 'none' } : await this.read(this.dataPath);
    for (const ms of RETRY_MS) {
      if (got.kind === 'data' || got.kind === 'none') break;
      await (this.host.wait ?? ((t) => new Promise((done) => window.setTimeout(done, t))))(ms);
      look = await this.lookOf(this.dataPath);
      got = await this.read(this.dataPath);
    }
    if (got.kind === 'none') {
      this.seen.delete(this.dataPath);
      this.clear('locked', this.dataPath);
      return 'none';
    }
    if (got.kind === 'locked') {
      this.trouble({ kind: 'locked', path: this.dataPath, reason: got.reason });
      return 'refused';
    }
    const raw = got.kind === 'data' ? got.raw : {};
    const settings = isObject(raw.settings) ? raw.settings : {};
    const read = readStore(raw.store);
    const { store, unstamped } = read;
    // Since 0.4.0 there is always a store. Without one, the file does not say that all was removed.
    const damaged = read.damaged || (raw.store === undefined && settings.saved !== undefined);
    const noSettings = got.kind === 'damaged' || (raw.settings !== undefined && !isObject(raw.settings));
    if (damaged || noSettings) {
      if (!await this.setAside(this.dataPath, got.kind === 'data', noSettings)) return 'refused';
      this.dirty = true;
    }
    this.clear('locked', this.dataPath);
    this.remember(this.dataPath, look);
    this.isUnproven = false;
    this.hasReadSettings ||= !noSettings;
    this.takeSettings(settings);
    // What is missing in a damaged or an empty file was not removed. 0.3.0 leaves an Outcome of each note that it removes.
    this.take(store, unstamped, damaged || !missingFrom(emptyStore(), store) ? undefined : heldBeside(settings));
    if (missingFrom(store, this.store) || lacksSettings(settings, this.dated)) this.dirty = true;
    return 'taken';
  }

  /** Copy a file that cannot be read, byte for byte, so that its place can be written. */
  private async setAside(path: string, part: boolean, hadSettings: boolean): Promise<boolean> {
    const time = new Date(this.now()).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
    const name = nameOf(path);
    const dot = name.lastIndexOf('.');
    try {
      const taken = new Set((await this.host.disk.list(this.host.dir)).files.map(nameOf));
      let copy = `${name.slice(0, dot)}.damaged-${time}${name.slice(dot)}`;
      for (let i = 2; taken.has(copy); i++) copy = `${name.slice(0, dot)}.damaged-${time}-${i}${name.slice(dot)}`;
      const at = `${this.host.dir}/${copy}`;
      await this.host.disk.copy(path, at);
      const [was, is] = [await this.host.disk.stat(path), await this.host.disk.stat(at)];
      if (!is || is.size !== was?.size) throw new Error('The copy is not complete.');
      this.damaged.push({ path: at, name, part, hadSettings });
      return true;
    } catch (e) {
      this.trouble({ kind: 'locked', path, reason: reasonOf(e) });
      return false;
    }
  }

  private async write(): Promise<void> {
    await this.writeOwn();
    if (!this.dirty) return;
    // A sync tool can have replaced data.json a moment ago. It would be lost under this save.
    if (await this.takeOutside(() => this.takeData()) === 'refused') return;
    await this.writeOwn();
    this.dirty = false;
    const before = await this.lookOf(this.dataPath);
    const from = this.now();
    const data = { settings: writeSettings(this.dated, heldIn(this.store, this.clock)), store: this.store };
    let reason = 'Obsidian could not write it.';
    try {
      await this.host.saveData(data);
    } catch (e) {
      reason = reasonOf(e);
    }
    const s = await this.host.disk.stat(this.dataPath).catch(() => null);
    const look = s ? `${s.mtime}:${s.size}` : '';
    // On a disk that keeps whole seconds, a save can look like the one before it.
    if (!s || (look === before && !await this.holds(this.dataPath, data))) {
      this.dirty = true;
      this.trouble({ kind: 'unsaved', path: this.dataPath, reason });
      return;
    }
    this.clear('unsaved', this.dataPath);
    this.isUnproven = true;
    // Obsidian gives its save the time of the call. Another time means that another file is there already, unread.
    if (s.mtime >= from - 1 && s.mtime <= this.now() + 1) this.remember(this.dataPath, look);
    else this.seen.delete(this.dataPath);
  }

  private async holds(path: string, data: unknown): Promise<boolean> {
    const got = await this.read(path);
    return got.kind === 'data' && JSON.stringify(got.raw) === JSON.stringify(data);
  }

  // -------------------------------------------------------------------------
  // One file for each computer

  private async files(): Promise<string[]> {
    const { files } = await this.host.disk.list(this.host.dir).catch(() => ({ files: [] as string[] }));
    return files.filter((f) => /^notes-.+\.jsonl$/.test(nameOf(f)) && !nameOf(f).includes('.damaged-'));
  }

  private ownNumber(path: string): number {
    const m = /^notes-([0-9a-z]+)-(\d+)\.jsonl$/.exec(nameOf(path));
    return m?.[1] === this.computer ? Number(m[2]) : 0;
  }

  private async ownFiles(): Promise<string[]> {
    return (await this.files()).filter((f) => this.ownNumber(f)).sort((a, b) => this.ownNumber(a) - this.ownNumber(b));
  }

  /** Another computer has our name. What both wrote until now is read like the files of any other computer. */
  private async checkName(): Promise<void> {
    if ((await this.ownFiles()).every((f) => this.made.has(f))) return;
    const { clock } = this;
    this.computer = newComputer();
    this.clock = new Clock(this.computer, this.now);
    this.clock.seeStamp(clock.latest());
    this.ownPath = null;
    this.made = new Set();
    this.host.onFiles?.(this.computer, []);
  }

  /** Not 1, 2, 3: two programs would both write the same one. */
  private newOwn(old: string[]): string {
    const path = `${this.host.dir}/notes-${this.computer}-${Math.max(this.now(), ...old.map((f) => this.ownNumber(f) + 1))}.jsonl`;
    this.made = new Set([...old, path]);
    this.host.onFiles?.(this.computer, [...this.made]);
    return path;
  }

  private async readLines(path: string): Promise<{ stores: NoteStore[]; settings: Settings[]; bad: number; bytes: number; isCut: boolean }> {
    const text = await this.host.disk.read(path);
    const stores: NoteStore[] = [];
    const settings: Settings[] = [];
    let bad = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const raw: unknown = JSON.parse(line);
        if (!isObject(raw)) throw new Error('Not a change.');
        if (isObject(raw.settings)) settings.push(raw.settings);
        if (raw.store === undefined) continue;
        const { store, damaged } = readStore(raw.store);
        stores.push(store);
        if (damaged) bad++;
      } catch {
        bad++;
      }
    }
    return { stores, settings, bad, bytes: text.length, isCut: !stores.length && text.startsWith(ALL) };
  }

  /** What this computer wrote down. `unread` are files of its own that cannot be opened now. */
  private async readOwn(): Promise<{ store: NoteStore; dated: Dated; files: string[]; unread: Set<string>; isStale: boolean }> {
    const files = await this.ownFiles();
    const unread = new Set<string>();
    const stores: NoteStore[] = [];
    let dated: Dated = {};
    let isStale = files.length >= OWN_FILES;
    let bytes = 0;
    for (const f of files) {
      try {
        const got = await this.readLines(f);
        stores.push(...got.stores);
        for (const said of got.settings) dated = joinSettings(dated, said, this.clock);
        bytes += got.bytes;
        if (!got.bad) continue;
        // Half written. What it was to replace is still there, so nothing is lost with it.
        if (got.isCut && f !== files[0]) isStale = true;
        else if (await this.setAside(f, got.stores.length > 0, true)) isStale = true;
        else unread.add(f);
      } catch (e) {
        this.trouble({ kind: 'locked', path: f, reason: reasonOf(e) });
        unread.add(f);
        isStale = true;
      }
    }
    const all = merge(...stores);
    // It can still have the text of notes that were removed longer ago than they are kept.
    const store = tidy(all, this.now());
    const hasOldWords = (s: NoteStore) => {
      const known = { ...s, gone: store.gone };
      return forgetAsides(known, this.now()) !== known;
    };
    const traced = new Set(store.outcomes.filter((o) => o.trace).map((o) => o.note));
    const hasOldTrace = (s: NoteStore) => s.outcomes.some((o) => o.trace && !traced.has(o.note));
    // Words against a note that the writer took away or replaced, or whose note is past its time.
    const objections = new Set(store.objections?.map((o) => o.words));
    const hasOldObjection = (s: NoteStore) => s.objections?.some((o) => !objections.has(o.words)) ?? false;
    if (store !== all || stores.some(hasOldWords) || stores.some(hasOldTrace) || stores.some(hasOldObjection)) isStale = true;
    if (bytes > SPARE_BYTES && bytes > 2 * JSON.stringify(store).length + SPARE_BYTES) isStale = true;
    return { store, dated, files, unread, isStale };
  }

  /** Files of its own that could not be opened: what they hold joins as soon as they can be. */
  private async retryOwn(): Promise<void> {
    for (const { kind, path } of this.troubles) {
      if (kind !== 'locked' || !this.ownNumber(path)) continue;
      const got = await this.readLines(path).catch(() => null);
      if (!got || (got.bad && !await this.setAside(path, got.stores.length > 0, true))) continue;
      for (const said of got.settings) this.takeSettings(said);
      this.take(merge(...got.stores));
      this.clear('locked', path);
    }
  }

  /** Write all this computer knows to a new file, and only then remove the older ones. */
  private async rewriteOwn(old: string[], unread: Set<string>): Promise<void> {
    const path = this.newOwn(old);
    try {
      const text = JSON.stringify({ all: true, settings: writeSettings(this.dated), store: this.store });
      await this.host.disk.write(path, text);
      if (await this.host.disk.read(path) !== text) throw new Error('The file is not complete.');
      this.ownPath = path;
      this.pending = [];
      for (const f of old) if (!unread.has(f)) await this.host.disk.remove(f);
    } catch (e) {
      this.trouble({ kind: 'unsaved', path, reason: reasonOf(e) });
    }
  }

  /**
   * The writer had it forgotten where words were rewritten, here or on another
   * computer. The own files still have it in their older lines. If they cannot
   * be written now, the next start does it.
   */
  private async clearOwn(): Promise<void> {
    const at = this.store.gone[FORGOTTEN];
    if (at === this.clearedOf || this.pending.length) return;
    this.clearedOf = at;
    const unread = new Set(this.troubles.filter((t) => t.kind === 'locked').map((t) => t.path));
    await this.rewriteOwn(await this.ownFiles(), unread);
  }

  private async writeOwn(): Promise<void> {
    await this.appendOwn();
    await this.clearOwn();
  }

  private async appendOwn(): Promise<void> {
    const lines = this.pending;
    if (!lines.length) return;
    this.ownPath ??= this.newOwn(await this.ownFiles());
    this.pending = [];
    try {
      // The line break comes first: if the last write was cut off, this line still stands by itself.
      await this.host.disk.append(this.ownPath, lines.map((l) => `\n${JSON.stringify(l)}`).join(''));
      for (const t of this.troubles) if (t.kind === 'unsaved' && t.path !== this.dataPath) this.clear('unsaved', t.path);
    } catch (e) {
      this.pending = [...lines, ...this.pending];
      this.trouble({ kind: 'unsaved', path: this.ownPath, reason: reasonOf(e) });
    }
  }

  /** Take in the files of other computers that changed. Their damage is theirs to repair. */
  private async readOthers(): Promise<void> {
    for (const f of await this.files()) {
      if (this.ownNumber(f)) continue;
      const look = await this.lookOf(f);
      if (look === this.seen.get(f)) continue;
      try {
        const got = await this.readLines(f);
        this.remember(f, look);
        for (const said of got.settings) this.takeSettings(said);
        this.take(merge(...got.stores));
      } catch {
        // Not here yet, or not to be opened now. The next look tries again.
      }
    }
  }
}
