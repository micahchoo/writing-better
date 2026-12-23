// Writing Better: an editor's notes on a paragraph (ADR 0003 in the bank).
//
// A command reads the editor and hands the paragraph to `coachParagraph`; the
// Coaching goes to plugin data keyed by path, the panel lists it and the
// editor marks its Quotes. The note's text is never written.

import { lstat } from 'node:fs/promises';
import { FileSystemAdapter, MarkdownView, Notice, Plugin, TFile, TFolder, requestUrl } from 'obsidian';
import type { Editor, TAbstractFile, WorkspaceLeaf } from 'obsidian';
import type { Card, Family } from './cards';
import { Stopped, coachParagraph } from './coach';
import type { CoachData, CoachPorts, Stage } from './coach';
import { cardFinder } from './finder';
import { highlightExtension } from './highlight';
import { anchor, currentParagraph } from './locate';
import { removalKey } from './merge';
import { Saved, newComputer } from './saved';
import type { Trouble } from './saved';
import { chatJson, checkServer, explainError } from './llm';
import type { Fetcher, LlmConfig } from './llm';
import { coachingAt, marksFor, stepTo } from './marks';
import { OldDownload } from './old-download';
import { paragraphAt, paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { DEFAULT_SETTINGS, WritingBetterSettingTab, megabytes } from './settings';
import type { WritingBetterSettings } from './settings';
import { adoptMoved, beforeMoves, clearDone, coachingsFor, describeReturn, dismiss, followMoves, isFresh, joinCopies, lastRemoval, lastUndone, leftBehind, putCoaching, redoReplacement, removePath, renameFolder, renamePath, restorePath, undoRemoval } from './store';
import type { NoteStore, Removal, StoredNote } from './store';
import { NotesView, VIEW_TYPE } from './view';
import type { Problem, RunState } from './view';
import cardsJson from '../data/cards.json';
import cuesJson from '../data/cues.json';
import familiesJson from '../data/families.json';

const NOT_READY = 'This note is still opening. Try again in a moment.';
const SECRET = 'writing-better-api-key';
/** Kept on this computer only: its name, and the files it wrote its notes to. */
const COMPUTER = 'writing-better-computer';
const FILES = 'writing-better-files';
/** On this computer: the writer chose to keep the old download. */
const KEEP_OLD = 'writing-better-keep-download';
/** Damaged files the writer has not said "Got it" to. */
const DAMAGED = 'writing-better-damaged';
/** Obsidian does not say when a sync tool brings a file with an older date than the last save. So the plugin looks by itself. */
const LOOK_MS = 30_000;
const NOTICE_MS = 20_000;
/** A paragraph shorter than this is not worth a model call when coaching a whole note. */
const MIN_WORDS = 12;
/** A file deleted and one created within this time can be one file, moved outside Obsidian. */
const MOVE_MS = 10_000;
/** How long to wait for an editor to hold the text of its own file. */
const OPENING_MS = 3000;
/** Text as it is compared between the disk and a view: Obsidian drops the byte order mark and may change line ends. */
const plain = (s: string) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

const fetcher: Fetcher = async (url, init) => {
  const body = init.method === 'GET' ? undefined : init.body;
  const res = await requestUrl({ url, method: init.method, headers: init.headers, body, throw: false });
  return { status: res.status, text: res.text };
};

/** Null as soon as the signal says so. */
const aborted = (signal: AbortSignal) => new Promise<null>((done) => signal.addEventListener('abort', () => done(null), { once: true }));

const STAGE_TEXT: Record<Stage, string> = { reading: 'reading', 'writing note': 'writing a note' };

/**
 * What the view last loaded from or saved to its file; null while it loads.
 * Obsidian does not document `lastSavedData`. If it goes, `data` serves: that
 * one follows the typing, so notes then wait for the save after each edit.
 */
function onDisk(view: MarkdownView): string | null {
  const { lastSavedData } = view as MarkdownView & { lastSavedData?: string | null };
  return lastSavedData === undefined ? view.data : lastSavedData;
}

export default class WritingBetterPlugin extends Plugin {
  override settings: WritingBetterSettings = { ...DEFAULT_SETTINGS };
  private saved!: Saved;
  private isReady = false;
  private settling: 'no' | 'yes' | 'again' = 'no';
  private tab: WritingBetterSettingTab | null = null;
  private data!: CoachData;
  private refreshMarks: () => void = () => {};
  private runState: RunState = { running: false, stopping: false, text: '', done: 0, total: 0 };
  private stopper: AbortController | null = null;
  /** What is missing before coaching can work: the server, or a model on it. */
  private missing: Problem | null = null;
  /** The newest check of the server, and how to leave it for a newer one. */
  private newest: Promise<LlmConfig | null> = Promise.resolve(null);
  private checking: AbortController | null = null;
  /** The coaching that could not start for want of a model. It goes on when the writer takes one. */
  private waiting: { file: TFile; paragraphs: string[] } | null = null;
  private oldDownload!: OldDownload;
  /** The size of the download that 0.4.0 needed; 0 when there is none. */
  oldBytes = 0;
  /** The note selected in the panel. */
  private activeNote: string | null = null;
  /** The file the panel follows: the last Markdown file that was active. */
  private followed: TFile | null = null;
  /** The followed file's text while no editor has it open. */
  private closed: { file: TFile; text: string } | null = null;
  /** With what each view was last seen to hold its own file: that file, its text on the disk, the text in the editor. */
  private proven = new WeakMap<MarkdownView, { file: TFile; data: string; text: string }>();
  /** Files created in the last seconds. */
  private created: { file: TFile; at: number }[] = [];
  /** The file whose text is awaited for the panel. */
  private reading: TFile | null = null;
  /** The panel offers to undo a removal made after this. An older one is in the More menu. */
  private offerUndoAfter = Date.now();

  override async onload(): Promise<void> {
    await this.loadSaved();
    const cards = cardsJson as Card[];
    this.data = { find: cardFinder(cards, cuesJson), cards: new Map(cards.map((c) => [c.id, c])), families: familiesJson as Family[] };
    this.oldDownload = new OldDownload(this.app.vault.adapter, `${this.dir()}/model`, (path) => this.isLink(path));

    this.registerView(VIEW_TYPE, (leaf) => new NotesView(leaf, {
      current: () => this.current(),
      run: () => this.runState,
      problems: () => [...this.saved.troubles.map((t) => problemOf(t, this.saved.troubles)), this.missing, this.oldProblem()].filter((p): p is Problem => p !== null),
      active: () => this.activeNote,
      familyName: (id) => familyName(id),
      coachParagraph: () => void this.coachAtCursor(),
      coachNote: () => void this.coachWholeNote(),
      askAgain: (paragraph) => void this.askAgain(paragraph),
      stop: () => this.stop(),
      clearDone: () => void this.clearDone(),
      recheck: () => void this.recheck(),
      useModel: (name) => void this.useModel(name),
      deleteOld: () => void this.deleteOld(),
      keepOld: () => this.keepOld(),
      look: () => void this.saved.look(),
      hideTrouble: (path) => this.saved.dismissTrouble(path),
      reveal: (n) => void this.reveal(n),
      select: (id) => this.select(id),
      dismiss: (id) => void this.dismiss(id),
      removal: () => this.removal(),
      offersUndo: () => this.offersUndo(),
      undo: () => void this.undo(),
      hideUndo: () => this.hideUndo(),
      newer: () => this.followed && lastUndone(this.store, this.followed.path),
      takeNewer: () => void this.takeNewer(),
    }));
    const marks = highlightExtension({
      coachingsOf: (path) => coachingsFor(this.store, path),
      active: () => this.activeNote,
      pick: (path, id) => this.pick(path, id),
      cursor: (path, offset) => this.cursorMoved(path, offset),
    });
    this.refreshMarks = marks.refresh;
    this.registerEditorExtension(marks.extension);

    this.addRibbonIcon('message-square-text', 'Open writing notes', () => void this.openPanel());
    this.addCommand({ id: 'coach-paragraph', name: 'Coach this paragraph', editorCallback: () => void this.coachAtCursor() });
    this.addCommand({ id: 'coach-note', name: 'Coach this note', editorCallback: () => void this.coachWholeNote() });
    this.addCommand({ id: 'next-note', name: 'Go to the next writing note', editorCallback: (editor) => this.step(editor, 1) });
    this.addCommand({ id: 'previous-note', name: 'Go to the previous writing note', editorCallback: (editor) => this.step(editor, -1) });
    this.addCommand({ id: 'stop', name: 'Stop coaching', checkCallback: (checking) => {
      if (!this.runState.running) return false;
      if (!checking) this.stop();
      return true;
    } });
    this.addCommand({ id: 'undo-removal', name: 'Bring back the last removed notes', checkCallback: (checking) => {
      if (!this.removal()) return false;
      if (!checking) void this.undo();
      return true;
    } });
    this.addCommand({ id: 'open-panel', name: 'Open writing notes', callback: () => void this.openPanel() });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu) => {
      menu.addItem((i) => i.setTitle('Coach this paragraph').setIcon('message-square-text').setSection('writing-better').onClick(() => void this.coachAtCursor()));
      menu.addItem((i) => i.setTitle('Coach this note').setIcon('messages-square').setSection('writing-better').onClick(() => void this.coachWholeNote()));
    }));

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.follow()));
    this.registerEvent(this.app.workspace.on('editor-change', () => this.renderPanels()));
    this.registerEvent(this.app.vault.on('rename', (file, old) => {
      this.renamed(file, old);
      void this.restore(file);
    }));
    this.registerEvent(this.app.vault.on('delete', (file) => {
      if (file === this.followed) this.followed = null;
      void this.update(removePath(this.store, file.path, Date.now()));
      this.follow();
      void this.followMoves().then(() => this.settle());
    }));
    this.registerEvent(this.app.vault.on('modify', (file) => {
      if (file === this.closed?.file) this.closed = null;
      if (file === this.reading) this.reading = null;
      if (file === this.followed) this.renderPanels();
      void this.restore(file);
      // Two files that changed names on another computer come as two changed texts.
      if ([...leftBehind(this.store).values()].some((paths) => paths.includes(file.path))) void this.settle();
    }));
    this.tab = new WritingBetterSettingTab(this.app, this);
    this.addSettingTab(this.tab);
    this.registerInterval(window.setInterval(() => void this.saved.look(), LOOK_MS));
    this.registerDomEvent(window, 'focus', () => void this.saved.look());
    this.app.workspace.onLayoutReady(() => {
      this.isReady = true;
      void this.lookForOld();
      this.follow();
      // Before the layout is ready, Obsidian says "create" for every file in the vault.
      this.registerEvent(this.app.vault.on('create', (file) => {
        void this.restore(file);
        if (!(file instanceof TFile) || file.extension !== 'md') return;
        this.created = [...this.created.filter((c) => Date.now() - c.at < MOVE_MS), { file, at: Date.now() }];
        void this.followMoves().then(() => this.settle());
      }));
      void this.settle();
    });
  }

  // ---------------------------------------------------------------------------
  // Persistence

  /** Damaged files that a notice was shown for since the start. */
  private told = new Set<string>();

  private get store(): NoteStore {
    return this.saved.store;
  }

  private async loadSaved(): Promise<void> {
    const known: unknown = this.app.loadLocalStorage(COMPUTER);
    const computer = typeof known === 'string' && /^[0-9a-z]{6,}$/.test(known) ? known : newComputer();
    const remember = (name: string, files: string[]) => {
      this.app.saveLocalStorage(COMPUTER, name);
      this.app.saveLocalStorage(FILES, files);
    };
    if (computer !== known) remember(computer, []);
    const files: unknown = this.app.loadLocalStorage(FILES);
    const disk = this.app.vault.adapter;
    this.saved = new Saved({
      disk,
      dir: this.dir(),
      computer,
      files: Array.isArray(files) ? files.filter((f) => typeof f === 'string') : [],
      onFiles: remember,
      saveData: (data) => this.saveData(data),
      onOutside: () => this.changedOutside(),
      onTrouble: () => this.showTrouble(),
    });
    const damaged = (this.app.loadLocalStorage(DAMAGED) ?? []) as Trouble[];
    for (const t of damaged) if (await disk.exists(t.path)) this.saved.troubles.push(t);
    this.register(() => this.saved.close());
    await this.saved.open();
    this.readSettings();
    this.showTrouble();
  }

  /** The settings as the person last had them before a change. */
  private shown: WritingBetterSettings = DEFAULT_SETTINGS;

  private readSettings(): void {
    this.settings = { ...DEFAULT_SETTINGS, ...this.saved.settings, apiKey: this.app.secretStorage.getSecret(SECRET) ?? '' };
    this.shown = { ...this.settings };
  }

  /** Obsidian calls this when data.json was written outside Obsidian. */
  override onExternalSettingsChange(): Promise<void> {
    return this.saved.look();
  }

  /** Another computer's notes or settings are in. */
  private changedOutside(): void {
    const { baseUrl, model } = this.settings;
    this.readSettings();
    if (baseUrl !== this.settings.baseUrl || model !== this.settings.model) {
      this.tab?.update();
      void this.recheck();
    }
    this.refreshMarks();
    this.renderPanels();
    void this.settle();
  }

  private showTrouble(): void {
    const damaged = this.saved.troubles.filter((t) => t.kind === 'damaged');
    for (const t of damaged) {
      if (this.told.has(t.path)) continue;
      this.told.add(t.path);
      // It lies over the panel, so it goes by itself. The row in the panel stays, and the notice comes again at the next start.
      new Notice(`Writing Better: ${problemOf(t, damaged).detail}`, NOTICE_MS);
    }
    this.app.saveLocalStorage(DAMAGED, damaged.length ? damaged : null);
    this.renderPanels();
  }

  async saveSettings(): Promise<void> {
    const { apiKey, ...settings } = this.settings;
    this.app.secretStorage.setSecret(SECRET, apiKey);
    // Only what the person changed. A default that nobody chose, or a value from before another computer's came in, must not win.
    const before: Record<string, unknown> = { ...this.shown };
    this.shown = { ...this.settings };
    this.saved.updateSettings(Object.fromEntries(Object.entries(settings).filter(([key, value]) => before[key] !== value)));
    await this.saved.flush();
    void this.recheck();
  }

  private readonly exists = (path: string) => this.app.vault.getFileByPath(path) !== null;

  private async update(next: NoteStore): Promise<void> {
    if (next === this.store) return;
    this.saved.update(beforeMoves(next, this.exists));
    this.refreshMarks();
    this.renderPanels();
    await this.saved.flush();
  }

  /**
   * Bring the notes to where their files are now. Another computer can have
   * notes for the old name of a file, or can have deleted what is still here.
   */
  private async settle(): Promise<void> {
    // Until the layout is ready the vault can seem to have no files. One round at a time: each `await` below can end in another.
    if (this.settling !== 'no') this.settling = 'again';
    if (!this.isReady || this.settling !== 'no') return;
    this.settling = 'yes';
    try {
      for (const path of Object.keys(this.store.deleted)) await this.restore(this.app.vault.getAbstractFileByPath(path));
      for (const [from, paths] of leftBehind(this.store)) {
        const texts = new Map<string, string>();
        for (const path of new Set([from, ...paths])) {
          const file = this.app.vault.getFileByPath(path);
          const text = file && await this.app.vault.read(file).catch(() => null);
          if (typeof text === 'string') texts.set(path, text);
        }
        await this.update(followMoves(this.store, from, texts));
      }
      await this.update(joinCopies(this.store));
    } finally {
      const again = (this.settling as string) === 'again';
      this.settling = 'no';
      if (again) void this.settle();
    }
  }

  /** The folder that was renamed last. Obsidian tells of the folder first, then of each file in it. */
  private folder: { from: string; to: string; told: Set<string> } | null = null;

  private renamed(file: TAbstractFile, old: string): void {
    const { folder } = this;
    if (folder && old.startsWith(`${folder.from}/`) && file.path === folder.to + old.slice(folder.from.length) && !folder.told.has(old)) {
      // Later, a new file can have this name and go the same way.
      folder.told.add(old);
      if (!coachingsFor(this.store, file.path).length) return;
      this.refreshMarks();
      this.renderPanels();
    } else if (file instanceof TFolder) {
      this.folder = { from: old, to: file.path, told: new Set() };
      void this.update(renameFolder(this.store, old, file.path, (was, is) => this.exists(is) || this.exists(was)));
    } else if (old.endsWith('.md') || file.path.endsWith('.md')) void this.update(renamePath(this.store, old, file.path));
  }

  /** Give a file that came back after a deletion the notes it had. */
  private async restore(file: TAbstractFile | null): Promise<void> {
    if (!(file instanceof TFile) || !this.store.deleted[file.path]) return;
    // From the disk: an editor that is opening this file can still hold the text of the note before it.
    const text = await this.app.vault.read(file).catch(() => null);
    if (text !== null) await this.update(restorePath(this.store, file.path, text));
  }

  /** A file moved outside Obsidian is seen as one deleted and one created, in either order. */
  private async followMoves(): Promise<void> {
    const now = Date.now();
    const gone = Object.entries(this.store.deleted).filter(([, d]) => now - d.at < MOVE_MS).map(([path]) => path);
    if (!gone.length) return;
    for (const { file, at } of this.created) {
      if (now - at >= MOVE_MS || coachingsFor(this.store, file.path).length) continue;
      const text = await this.app.vault.read(file).catch(() => null);
      if (text === null) continue;
      for (const path of gone) if (path !== file.path && !this.app.vault.getFileByPath(path)) await this.update(adoptMoved(this.store, path, file.path, text, this.exists));
    }
  }

  // ---------------------------------------------------------------------------
  // What is missing before coaching can work

  /** The plugin's own folder. */
  private dir(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  private async isLink(path: string): Promise<boolean> {
    const { adapter } = this.app.vault;
    return adapter instanceof FileSystemAdapter && await lstat(adapter.getFullPath(path)).then((s) => s.isSymbolicLink(), () => false);
  }

  private llmConfig(): LlmConfig {
    return { baseUrl: this.settings.baseUrl, model: this.settings.model, fetcher, apiKey: this.settings.apiKey };
  }

  /** Check the server and its model. Gives what to coach with, or null when it cannot. */
  private recheck(): Promise<LlmConfig | null> {
    // The settings can change while a slow server is asked. Who waits for the old check gets this one.
    this.checking?.abort();
    this.checking = new AbortController();
    return this.newest = this.check(this.llmConfig(), this.checking.signal);
  }

  private async check(cfg: LlmConfig, isOld: AbortSignal): Promise<LlmConfig | null> {
    const check = await Promise.race([checkServer(cfg), aborted(isOld)]);
    if (!check || isOld.aborted) return this.newest;
    this.missing = check.ok ? null : { label: 'Language model', detail: check.problem, action: check.choices ? 'choose' : 'recheck', choices: check.choices };
    if (check.ok) this.waiting = null;
    this.renderPanels();
    return check.ok ? cfg : null;
  }

  private async useModel(name: string): Promise<void> {
    const { waiting } = this;
    this.waiting = null;
    this.settings.model = name;
    await this.saveSettings();
    this.tab?.update();
    if (waiting && waiting.file === this.followed) await this.coachAgain(waiting.file, waiting.paragraphs);
  }

  private async lookForOld(): Promise<void> {
    const before = this.oldBytes;
    this.oldBytes = await this.oldDownload.bytes().catch(() => 0);
    if (before === this.oldBytes) return;
    this.renderPanels();
    this.tab?.update();
  }

  private oldProblem(): Problem | null {
    if (!this.oldBytes || this.app.loadLocalStorage(KEEP_OLD)) return null;
    return {
      label: 'Old download',
      detail: `This version finds the craft cards without the embedding model. Its files, ${megabytes(this.oldBytes)}, are still in the plugin’s folder. If other computers share this vault, install 0.5.0 there before you delete them.`,
      action: 'deleteOld',
    };
  }

  private keepOld(): void {
    this.app.saveLocalStorage(KEEP_OLD, true);
    this.renderPanels();
  }

  async deleteOld(): Promise<void> {
    const had = this.oldBytes;
    try {
      const result = await this.oldDownload.remove();
      const freed = had - await this.oldDownload.bytes();
      const words = [freed > 0 ? `${megabytes(freed)} deleted.` : '', result === 'linked' ? 'Files behind a link were left as they are: something else can use them. Delete them yourself, or choose Keep files.' : ''].filter(Boolean).join(' ');
      if (words) new Notice(`Writing Better: ${words}`);
    } catch (e) {
      const [reason] = (e instanceof Error ? e.message : String(e)).split(/, \w+ '/);
      new Notice(`Writing Better: some files of the old download could not be deleted (${reason}). Try again after a restart.`);
    }
    await this.lookForOld();
  }

  // ---------------------------------------------------------------------------
  // Coaching

  private ports(cfg: LlmConfig): CoachPorts {
    return { chat: (messages, schema, maxTokens) => chatJson(cfg, messages, schema, maxTokens) };
  }

  /** The editor the owner is looking at, read before anything opens. */
  private editor(): { view: MarkdownView; editor: Editor; file: TFile } | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.followedView();
    return view?.file ? { view, editor: view.editor, file: view.file } : null;
  }

  private viewOf(file: TFile | null): MarkdownView | null {
    if (!file) return null;
    return this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file) ?? null;
  }

  private followedView(): MarkdownView | null {
    return this.viewOf(this.followed);
  }

  /**
   * The editor's text, or null while it can be another note's: Obsidian names
   * the new file first and loads its text later, on a slow disk seconds later,
   * and says nothing in between. So a view is trusted once what it last loaded
   * or saved is what its file holds. A save keeps that trust: it writes the
   * text last seen in the editor. A click on the panel can cause one.
   */
  private editorText(view: MarkdownView): string | null {
    const seen = this.proven.get(view);
    const data = onDisk(view);
    if (!seen || data === null || seen.file !== view.file || (seen.data !== data && seen.text !== data)) return null;
    seen.data = data;
    seen.text = view.editor.getValue();
    return seen.text;
  }

  private async prove(view: MarkdownView): Promise<void> {
    const file = view.file;
    const disk = file && await this.app.vault.read(file).catch(() => null);
    const data = onDisk(view);
    if (!file || disk === null || data === null || view.file !== file) return;
    if (plain(disk) === plain(data)) this.proven.set(view, { file, data, text: data });
  }

  /**
   * The file's text as the writer has it: the open editor's, else the disk's;
   * null when it cannot be had. A note may be judged against this only. An
   * empty string stood for "not open" until 0.3.0, so with the note closed
   * each note looked done, and Clear done took them all.
   */
  private async textOf(file: TFile): Promise<string | null> {
    const until = Date.now() + OPENING_MS;
    for (;;) {
      const view = this.viewOf(file);
      if (view) {
        const text = this.editorText(view);
        if (text !== null) return text;
        await this.prove(view);
        if (this.viewOf(file) === view && this.editorText(view) !== null) continue;
      } else {
        const text = await this.app.vault.read(file).catch(() => null);
        if (!this.viewOf(file)) return text;
      }
      if (Date.now() > until) return null;
      await new Promise((done) => window.setTimeout(done, 30));
    }
  }

  /** The view that shows this file, opened if it is not open. */
  private async openView(file: TFile): Promise<MarkdownView | null> {
    const open = this.viewOf(file);
    if (open) return open;
    // After a restart a tab in the background holds no view until it is shown.
    const waiting = this.app.workspace.getLeavesOfType('markdown').find((l) => l.getViewState().state?.file === file.path);
    if (waiting) await this.app.workspace.revealLeaf(waiting);
    else await this.app.workspace.getLeaf(false).openFile(file);
    return this.viewOf(file);
  }

  private async coachAtCursor(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = await this.textOf(at.file);
    if (text === null) return void new Notice(NOT_READY);
    const p = paragraphAt(text, at.editor.posToOffset(at.editor.getCursor()));
    if (!p) return void new Notice('Click inside a paragraph of prose first.');
    await this.run(at.file, [p], text, 0);
  }

  private async coachWholeNote(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = await this.textOf(at.file);
    if (text === null) return void new Notice(NOT_READY);
    const seen = new Set<string>();
    const long = paragraphs(text).filter((p) => !seen.has(p.text) && seen.add(p.text)).filter((p) => p.text.split(/\s+/).length >= MIN_WORDS);
    if (!long.length) return void new Notice('This note has no paragraph long enough to coach.');
    const ps = long.filter((p) => !isFresh(this.store, at.file.path, p.text));
    if (!ps.length) {
      this.setRun({ text: 'Every paragraph is already coached. Edit one, or use Coach again on its group.' });
      return void this.openPanel();
    }
    await this.run(at.file, ps, text, long.length - ps.length);
  }

  private async askAgain(coached: string): Promise<void> {
    if (this.followed) await this.coachAgain(this.followed, [coached]);
  }

  /** Coach these paragraphs as they are in the note now. */
  private async coachAgain(file: TFile, before: string[]): Promise<void> {
    const text = await this.textOf(file);
    if (text === null) return void new Notice(NOT_READY);
    const now = new Set(before.map((was) => currentParagraph(text, was)?.from));
    const ps = paragraphs(text).filter((p) => now.has(p.from));
    if (!ps.length) return void new Notice('That paragraph is no longer in the note.');
    await this.run(file, ps, text, 0);
  }

  private async run(file: TFile, ps: Paragraph[], text: string, skipped: number): Promise<void> {
    if (this.runState.running) return void new Notice('Still coaching. Wait for it to finish, or stop it.');
    await this.openPanel();
    this.setRun({ running: true, stopping: false, text: 'Checking the server…', done: 0, total: ps.length });
    const stopper = new AbortController();
    this.stopper = stopper;
    this.waiting = null;
    const cfg = await Promise.race([this.recheck(), aborted(stopper.signal)]);
    if (!cfg || stopper.signal.aborted) {
      this.stopper = null;
      if (!stopper.signal.aborted) this.waiting = { file, paragraphs: ps.map((p) => p.text) };
      this.setRun({ running: false, stopping: false, text: stopper.signal.aborted ? 'Stopped. No text was sent.' : 'Coaching cannot start yet. See below.' });
      return;
    }
    const ports = this.ports(cfg);
    const run = Date.now();
    let made = 0;
    let done = 0;
    let ending = '';
    try {
      for (const [i, p] of ps.entries()) {
        const where = ps.length > 1 ? `Paragraph ${i + 1} of ${ps.length}: ` : '';
        const r = await coachParagraph(ports, this.data, { title: file.basename, before: p.before, paragraph: p.text }, {
          signal: stopper.signal,
          onStage: (stage) => this.setRun({ text: `${where}${STAGE_TEXT[stage]}…` }),
        });
        if (!this.app.vault.getFileByPath(file.path)) {
          ending = 'Stopped: the note was deleted.';
          break;
        }
        const now = Date.now();
        const notes: StoredNote[] = r.notes.map((n, k) => ({ ...n, id: `${now}-${i}-${k}-${this.saved.computer}`, paragraph: p.text, at: now }));
        made += notes.length;
        done++;
        this.setRun({ done });
        // Against the text the paragraph was taken from. The disk can be behind the editor, and the editor moves on during a run.
        await this.update(putCoaching(this.store, file.path, text, { id: `${now}.${i}.${this.saved.computer}`, paragraph: p.text, sayback: r.sayback, job: r.job, at: now, notes }, now, run));
      }
    } catch (e) {
      if (e instanceof Stopped) {
        ending = `Stopped after ${done} of ${ps.length} ${ps.length === 1 ? 'paragraph' : 'paragraphs'}.`;
      } else {
        const message = explainError(e instanceof Error ? e.message : String(e), cfg);
        ending = `Stopped: ${message}`;
        new Notice(`Writing Better: ${message}`);
      }
    } finally {
      this.stopper = null;
      const notes = `${made} ${made === 1 ? 'note' : 'notes'}`;
      const summary = ending ? `${ending}${made ? ` ${notes} so far.` : ''}` : `${notes} on ${done} ${done === 1 ? 'paragraph' : 'paragraphs'}.`;
      const skip = skipped ? ` ${skipped} already coached, skipped.` : '';
      this.setRun({ running: false, stopping: false, text: `${summary}${skip}` });
    }
  }

  private stop(): void {
    if (!this.stopper) return;
    this.stopper.abort();
    this.setRun({ stopping: true });
  }

  private setRun(next: Partial<RunState>): void {
    this.runState = { ...this.runState, ...next };
    this.renderPanels();
  }

  /** Change the followed note's Coachings, judged against its text as it is now. */
  private async change(act: (path: string, text: string) => NoteStore): Promise<void> {
    const file = this.followed;
    if (!file) return;
    const text = await this.textOf(file);
    if (text === null) return void new Notice(`${NOT_READY} Its writing notes were left as they are.`);
    await this.update(act(file.path, text));
  }

  private async dismiss(id: string): Promise<void> {
    if (this.activeNote === id) this.activeNote = null;
    await this.change((path, text) => dismiss(this.store, path, id, text, Date.now()));
  }

  private async clearDone(): Promise<void> {
    await this.change((path, text) => {
      const next = clearDone(this.store, path, text, Date.now());
      if (next === this.store) new Notice('No done notes to clear.');
      return next;
    });
  }

  /** What an undo would bring back to the followed note. */
  private removal(): Removal | null {
    return this.followed && lastRemoval(this.store, this.followed.path);
  }

  private async undo(): Promise<void> {
    const back = this.removal();
    if (!back) return;
    let isDone = false;
    await this.change((path, text) => {
      const last = lastRemoval(this.store, path);
      if (!last || removalKey(last) !== removalKey(back)) return this.store;
      isDone = true;
      return undoRemoval(this.store, path, text, Date.now());
    });
    if (!isDone) return;
    if (back.how === 'replaced' && !this.runState.running) this.setRun({ text: 'The older notes are back. To use the newer ones, open the more menu.' });
    this.show(back);
  }

  private async takeNewer(): Promise<void> {
    const newer = this.followed && lastUndone(this.store, this.followed.path);
    if (!newer) return;
    await this.change((path, text) => redoReplacement(this.store, path, text, Date.now()));
    if (!this.runState.running) this.setRun({ text: 'The newer notes are back.' });
    this.show(newer);
  }

  private show(back: Removal): void {
    const [first] = back.coachings.flatMap((c) => c.notes);
    const panels = this.panels();
    if (first) for (const view of panels) view.showNote(first.id);
    if (!panels.length) new Notice(`Brought back ${describeReturn(back)}.`);
  }

  /** Only for what was removed on this computer and just now. What another one removed is in the More menu. */
  private offersUndo(): boolean {
    const last = this.removal();
    return !!last && last.at > this.offerUndoAfter && removalKey(last).endsWith(`-${this.saved.computer}`);
  }

  private hideUndo(): void {
    this.offerUndoAfter = Date.now();
    this.renderPanels();
  }

  // ---------------------------------------------------------------------------
  // The panel and the editor, each pointing at the other

  private async openPanel(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf | null = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: false });
    await this.app.workspace.revealLeaf(leaf);
  }

  private panels(): NotesView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v): v is NotesView => v instanceof NotesView);
  }

  private follow(): void {
    // With the panel focused at startup no Markdown view is active; follow
    // the note the writer was last in rather than nothing.
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? (this.followed ? null : this.lastNote());
    if (file && file !== this.followed) {
      this.followed = file;
      this.activeNote = null;
      if (!this.runState.running) this.runState = { ...this.runState, text: '' };
    }
    this.renderPanels();
  }

  private lastNote(): TFile | null {
    const recent = this.app.workspace.getMostRecentLeaf()?.view;
    if (recent instanceof MarkdownView) return recent.file;
    return this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView)?.file ?? null;
  }

  /** The followed note. Its text is null until it is certain to be this note's. */
  private current(): { path: string; basename: string; text: string | null; coachings: ReturnType<typeof coachingsFor> } | null {
    const file = this.followed;
    if (!file) return null;
    const view = this.followedView();
    const text = view ? this.editorText(view) : this.closed?.file === file ? this.closed.text : null;
    if (text === null) void this.catchUp(file);
    return { path: file.path, basename: file.basename, text, coachings: coachingsFor(this.store, file.path) };
  }

  /** Draw the panel again as soon as the followed note's text can be had. */
  private async catchUp(file: TFile): Promise<void> {
    if (this.reading === file) return;
    this.reading = file;
    const text = await this.textOf(file);
    // The file changed, or the writer moved on, while it was awaited.
    if (this.reading !== file) return this.followed === file ? this.catchUp(file) : undefined;
    this.reading = null;
    if (text === null || this.followed !== file) return;
    if (!this.viewOf(file)) this.closed = { file, text };
    this.renderPanels();
  }

  private renderPanels(): void {
    for (const view of this.panels()) view.render();
  }

  private select(id: string | null): void {
    if (id === this.activeNote) return;
    this.activeNote = id;
    this.refreshMarks();
    for (const view of this.panels()) view.markActive(id);
  }

  /** A Quote was clicked in the editor: select its note and bring it into view. */
  private pick(path: string, id: string): void {
    if (path !== this.followed?.path) return;
    this.select(id);
    for (const view of this.panels()) view.showNote(id);
  }

  private cursorMoved(path: string, offset: number): void {
    const at = this.current();
    if (!at || at.text === null || path !== at.path) return;
    const here = at.coachings.length ? coachingAt(at.coachings, at.text, offset)?.paragraph ?? null : null;
    for (const view of this.panels()) view.markHere(here);
  }

  private step(editor: Editor, dir: 1 | -1): void {
    const at = this.current();
    if (!at) return;
    const text = at.text;
    if (text === null) return void new Notice(NOT_READY);
    const next = stepTo(marksFor(at.coachings, text, null).marks, editor.posToOffset(editor.getCursor('from')), dir);
    if (!next) return void new Notice('No writing notes in this note.');
    const range = { from: editor.offsetToPos(next.from), to: editor.offsetToPos(next.to) };
    editor.setSelection(range.from, range.to);
    editor.scrollIntoView(range, true);
    this.pick(at.path, next.id);
  }

  private async reveal(n: StoredNote): Promise<void> {
    const view = this.followed && await this.openView(this.followed);
    const text = this.followed && await this.textOf(this.followed);
    if (!view || text === null) return;
    const at = anchor(n, text);
    if (!at) return;
    const range = { from: view.editor.offsetToPos(at.from), to: view.editor.offsetToPos(at.to) };
    this.select(n.id);
    view.editor.setSelection(range.from, range.to);
    view.editor.scrollIntoView(range, true);
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
  }
}

/** A Family's id as the writer reads it: `word-choice` is "Word choice". */
function familyName(id: string): string {
  const words = id.replace(/[-_]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What happened to a file, where it is and what the writer can do. */
function problemOf(t: Trouble, all: Trouble[]): Problem {
  // Say only that notes are safe in a file if that file was written.
  const unsaved = all.filter((o) => o.kind === 'unsaved');
  if (t.kind === 'damaged') {
    const settings = t.settingsLost ? ' Check the server address and the model in the settings too.' : '';
    return {
      label: 'Saved notes',
      detail: `${t.part ? `Part of ${t.name}` : t.name} could not be read. The damaged file is kept as ${t.path}. ${t.found} ${t.found === 1 ? 'note was' : 'notes were'} loaded. If notes are missing, copy a good data.json into that folder, from a backup or another computer. Its notes are added to these.${settings}`,
      action: 'hide',
      path: t.path,
    };
  }
  // Node adds the call and the whole path to the reason. The path is here already.
  const [reason] = t.reason.split(/, \w+ '/);
  if (t.kind === 'locked') {
    const beside = unsaved.length ? '' : ' New notes are saved in another file beside it.';
    return { label: 'Saved notes', detail: `${t.path} cannot be opened or copied (${reason}). It is left as it is.${beside} Close other programs that use this file, or allow Obsidian to read it.`, action: 'look', path: t.path };
  }
  const isBeside = unsaved.length === 1 && t.path.endsWith('/data.json');
  const where = isBeside ? `Your last changes are saved in another file of the plugin, but not in ${t.path} (${reason}).` : `Your last changes are not in ${t.path} (${reason}). Keep Obsidian open.`;
  return { label: 'Saved notes', detail: `${where} Free some disk space, or allow Obsidian to write in that folder.`, action: 'look', path: t.path };
}
