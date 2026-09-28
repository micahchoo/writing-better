// Writing Better: an editor's notes on a paragraph (ADR 0003 in the bank).
//
// A command reads the editor and hands the paragraph to `coachParagraph`; the
// Coaching goes to plugin data keyed by path, the panel lists it and the
// editor marks its Quotes. The note's text is never written.

import { MarkdownView, Notice, Plugin, requestUrl } from 'obsidian';
import type { Editor, TFile, WorkspaceLeaf } from 'obsidian';
import { downloadModel, missingFiles, readModel } from './assets';
import type { Card, Family } from './cards';
import { Stopped, coachParagraph } from './coach';
import type { CoachData, CoachPorts, Stage } from './coach';
import { Embedder } from './embedder';
import { highlightExtension } from './highlight';
import { chatJson, checkServer, explainError } from './llm';
import type { Fetcher, LlmConfig } from './llm';
import { coachingAt, marksFor, stepTo } from './marks';
import { TOTAL_BYTES } from './model-files';
import { paragraphAt, paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { DEFAULT_SETTINGS, WritingBetterSettingTab } from './settings';
import type { WritingBetterSettings } from './settings';
import { anchor, clearDone, coachingsFor, currentParagraph, dismiss, emptyStore, isFresh, loadStore, putCoaching, removePath, renamePath } from './store';
import type { NoteStore, StoredNote } from './store';
import { NotesView, VIEW_TYPE } from './view';
import type { Problem, RunState } from './view';
import cardsJson from '../data/cards.json';
import familiesJson from '../data/families.json';
import spaceJson from '../data/space.json';

const SECRET = 'writing-better-api-key';
/** A paragraph shorter than this is not worth a model call when coaching a whole note. */
const MIN_WORDS = 12;

const fetcher: Fetcher = async (url, init) => {
  const body = init.method === 'GET' ? undefined : init.body;
  const res = await requestUrl({ url, method: init.method, headers: init.headers, body, throw: false });
  return { status: res.status, text: res.text };
};

const STAGE_TEXT: Record<Stage, string> = { reading: 'reading', 'finding cards': 'finding cards', 'writing note': 'writing a note' };

interface Saved {
  settings?: Partial<WritingBetterSettings>;
  store?: unknown;
}

export default class WritingBetterPlugin extends Plugin {
  override settings: WritingBetterSettings = { ...DEFAULT_SETTINGS };
  private store: NoteStore = emptyStore();
  private data!: CoachData;
  private embedder!: Embedder;
  private refreshMarks: () => void = () => {};
  private runState: RunState = { running: false, stopping: false, text: '', done: 0, total: 0 };
  private stopper: AbortController | null = null;
  /** What is missing before coaching can work: server, model, embedding model. */
  private missing: { server: Problem | null; embed: Problem | null } = { server: null, embed: null };
  private downloading = false;
  /** The note selected in the panel. */
  private activeNote: string | null = null;
  /** The file the panel follows: the last Markdown file that was active. */
  private followed: TFile | null = null;

  override async onload(): Promise<void> {
    await this.loadSaved();
    const cards = cardsJson as Card[];
    this.data = { space: spaceJson, cards: new Map(cards.map((c) => [c.id, c])), families: familiesJson as Family[] };
    this.embedder = new Embedder(async () => {
      if ((await missingFiles(this.app.vault.adapter, this.modelDir())).length) throw new Error('Download the embedding model first: see the Writing notes panel.');
      return readModel(this.app.vault.adapter, this.modelDir());
    });
    this.register(() => this.embedder.dispose());

    this.registerView(VIEW_TYPE, (leaf) => new NotesView(leaf, {
      current: () => this.current(),
      run: () => this.runState,
      problems: () => [this.missing.server, this.missing.embed].filter((p): p is Problem => p !== null),
      active: () => this.activeNote,
      familyName: (id) => familyName(id),
      coachParagraph: () => void this.coachAtCursor(),
      coachNote: () => void this.coachWholeNote(),
      askAgain: (paragraph) => void this.askAgain(paragraph),
      stop: () => this.stop(),
      clearDone: () => void this.clearDone(),
      recheck: () => void this.recheck(),
      download: () => void this.downloadModel().catch((e: unknown) => new Notice(e instanceof Error ? e.message : String(e))),
      reveal: (n) => this.reveal(n),
      select: (id) => this.select(id),
      dismiss: (id) => void this.dismiss(id),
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
    this.addCommand({ id: 'open-panel', name: 'Open writing notes', callback: () => void this.openPanel() });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu) => {
      menu.addItem((i) => i.setTitle('Coach this paragraph').setIcon('message-square-text').setSection('writing-better').onClick(() => void this.coachAtCursor()));
      menu.addItem((i) => i.setTitle('Coach this note').setIcon('messages-square').setSection('writing-better').onClick(() => void this.coachWholeNote()));
    }));

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.follow()));
    this.registerEvent(this.app.workspace.on('editor-change', () => this.renderPanels()));
    this.registerEvent(this.app.vault.on('rename', (file, old) => void this.update(renamePath(this.store, old, file.path))));
    this.registerEvent(this.app.vault.on('delete', (file) => void this.update(removePath(this.store, file.path))));
    this.addSettingTab(new WritingBetterSettingTab(this.app, this));
    this.app.workspace.onLayoutReady(() => this.follow());
  }

  // ---------------------------------------------------------------------------
  // Persistence

  private async loadSaved(): Promise<void> {
    const raw: unknown = await this.loadData();
    const saved = raw && typeof raw === 'object' ? (raw as Saved) : {};
    this.settings = { ...DEFAULT_SETTINGS, ...saved.settings, apiKey: this.app.secretStorage.getSecret(SECRET) ?? '' };
    this.store = loadStore(saved.store);
  }

  private async persist(): Promise<void> {
    const { apiKey: _key, ...settings } = this.settings;
    await this.saveData({ settings, store: this.store } satisfies Saved);
  }

  async saveSettings(): Promise<void> {
    this.app.secretStorage.setSecret(SECRET, this.settings.apiKey);
    await this.persist();
    void this.recheck();
  }

  private async update(next: NoteStore): Promise<void> {
    if (next === this.store) return;
    this.store = next;
    this.refreshMarks();
    this.renderPanels();
    await this.persist();
  }

  // ---------------------------------------------------------------------------
  // What is missing before coaching can work

  private modelDir(): string {
    return `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/model`;
  }

  async modelStatus(): Promise<string> {
    const missing = await missingFiles(this.app.vault.adapter, this.modelDir());
    if (!missing.length) return 'Installed.';
    const left = missing.reduce((s, f) => s + f.bytes, 0);
    return left === TOTAL_BYTES ? 'Not downloaded.' : `Incomplete: ${Math.round(left / 1e6)} MB still to download.`;
  }

  private llmConfig(): LlmConfig {
    return { baseUrl: this.settings.baseUrl, model: this.settings.model, fetcher, apiKey: this.settings.apiKey };
  }

  /** Check the server and the embedding model; true when both are ready. */
  private async recheck(): Promise<boolean> {
    const [server, status] = await Promise.all([checkServer(this.llmConfig()), this.modelStatus()]);
    this.missing = {
      server: server.ok ? null : { label: 'Language model', detail: server.problem, action: 'recheck' },
      embed: status === 'Installed.' ? null : {
        label: 'Embedding model',
        detail: this.downloading ? 'Downloading…' : `${status} A one-time download of about ${Math.round(TOTAL_BYTES / 1e6)} MB. It finds the craft cards; no writing is sent.`,
        action: this.downloading ? null : 'download',
      },
    };
    this.renderPanels();
    return server.ok && status === 'Installed.';
  }

  async downloadModel(): Promise<void> {
    const notice = new Notice('Downloading the embedding model…', 0);
    this.downloading = true;
    void this.recheck();
    try {
      await downloadModel(this.app.vault.adapter, this.modelDir(), (done, f) => notice.setMessage(`Downloading ${f.path} (${Math.round(done / 1e6)} of ${Math.round(TOTAL_BYTES / 1e6)} MB done)…`));
      this.embedder.dispose();
      notice.setMessage('The embedding model is installed.');
    } finally {
      this.downloading = false;
      void this.recheck();
      window.setTimeout(() => notice.hide(), 4000);
    }
  }

  // ---------------------------------------------------------------------------
  // Coaching

  private ports(): CoachPorts {
    const cfg = this.llmConfig();
    return {
      chat: (messages, schema, maxTokens) => chatJson(cfg, messages, schema, maxTokens),
      embed: (text) => this.embedder.embed(text),
    };
  }

  /** The editor the owner is looking at, read before anything opens. */
  private editor(): { view: MarkdownView; editor: Editor; file: TFile } | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.followedView();
    return view?.file ? { view, editor: view.editor, file: view.file } : null;
  }

  private followedView(): MarkdownView | null {
    return this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === this.followed) ?? null;
  }

  private async coachAtCursor(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = at.editor.getValue();
    const p = paragraphAt(text, at.editor.posToOffset(at.editor.getCursor()));
    if (!p) return void new Notice('Click inside a paragraph of prose first.');
    await this.run(at.file, [p], text, 0);
  }

  private async coachWholeNote(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = at.editor.getValue();
    const long = paragraphs(text).filter((p) => p.text.split(/\s+/).length >= MIN_WORDS);
    if (!long.length) return void new Notice('This note has no paragraph long enough to coach.');
    const ps = long.filter((p) => !isFresh(this.store, at.file.path, p.text));
    if (!ps.length) {
      this.setRun({ text: 'Every paragraph is already coached. Edit one, or use Coach again on its group.' });
      return void this.openPanel();
    }
    await this.run(at.file, ps, text, long.length - ps.length);
  }

  private async askAgain(coached: string): Promise<void> {
    const view = this.followedView();
    if (!view?.file) return;
    const text = view.editor.getValue();
    const now = currentParagraph(text, coached);
    const p = now && paragraphs(text).find((x) => x.from === now.from);
    if (!p) return void new Notice('That paragraph is no longer in the note.');
    await this.run(view.file, [p], text, 0);
  }

  private async run(file: TFile, ps: Paragraph[], text: string, skipped: number): Promise<void> {
    if (this.runState.running) return void new Notice('Still coaching. Wait for it to finish, or stop it.');
    await this.openPanel();
    this.setRun({ running: true, stopping: false, text: 'Checking the server…', done: 0, total: ps.length });
    if (!(await this.recheck())) {
      this.setRun({ running: false, text: 'Coaching needs the setup above.' });
      return;
    }
    const stopper = new AbortController();
    this.stopper = stopper;
    const ports = this.ports();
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
        const now = Date.now();
        const notes: StoredNote[] = r.notes.map((n, k) => ({ ...n, id: `${now}-${i}-${k}`, paragraph: p.text, at: now }));
        made += notes.length;
        done++;
        this.setRun({ done });
        const current = this.app.vault.getAbstractFileByPath(file.path) ? await this.app.vault.cachedRead(file) : text;
        await this.update(putCoaching(this.store, file.path, current, { paragraph: p.text, sayback: r.sayback, job: r.job, at: now, notes }, now));
      }
    } catch (e) {
      if (e instanceof Stopped) {
        ending = `Stopped after ${done} of ${ps.length} ${ps.length === 1 ? 'paragraph' : 'paragraphs'}.`;
      } else {
        const message = explainError(e instanceof Error ? e.message : String(e), this.settings);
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

  private async dismiss(id: string): Promise<void> {
    const at = this.current();
    if (!at) return;
    if (this.activeNote === id) this.activeNote = null;
    await this.update(dismiss(this.store, at.path, id, at.text, Date.now()));
  }

  private async clearDone(): Promise<void> {
    const at = this.current();
    if (at) await this.update(clearDone(this.store, at.path, at.text, Date.now()));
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

  private current(): { path: string; basename: string; text: string; coachings: ReturnType<typeof coachingsFor> } | null {
    const file = this.followed;
    if (!file) return null;
    return { path: file.path, basename: file.basename, text: this.followedView()?.editor.getValue() ?? '', coachings: coachingsFor(this.store, file.path) };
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
    if (!at || path !== at.path) return;
    const here = at.coachings.length ? coachingAt(at.coachings, at.text, offset)?.paragraph ?? null : null;
    for (const view of this.panels()) view.markHere(here);
  }

  private step(editor: Editor, dir: 1 | -1): void {
    const at = this.current();
    if (!at) return;
    const text = editor.getValue();
    const next = stepTo(marksFor(at.coachings, text, null).marks, editor.posToOffset(editor.getCursor('from')), dir);
    if (!next) return void new Notice('No writing notes in this note.');
    const range = { from: editor.offsetToPos(next.from), to: editor.offsetToPos(next.to) };
    editor.setSelection(range.from, range.to);
    editor.scrollIntoView(range, true);
    this.pick(at.path, next.id);
  }

  private reveal(n: StoredNote): void {
    const view = this.followedView();
    if (!view) return;
    const at = anchor(n, view.editor.getValue());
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

