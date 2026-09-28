// Writing Better: an editor's notes on a paragraph (ADR 0003 in the bank).
//
// A command reads the editor and hands the paragraph to `coachParagraph`; the
// notes go to plugin data keyed by path, the panel lists them and the editor
// marks their Quotes. The note's text is never written.

import { MarkdownView, Notice, Plugin, requestUrl } from 'obsidian';
import type { Editor, TFile, WorkspaceLeaf } from 'obsidian';
import { downloadModel, missingFiles, readModel } from './assets';
import type { Card, Family } from './cards';
import { coachParagraph } from './coach';
import type { CoachData, CoachPorts } from './coach';
import { Embedder } from './embedder';
import { highlightExtension } from './highlight';
import { chatJson } from './llm';
import type { Fetcher } from './llm';
import { TOTAL_BYTES } from './model-files';
import { paragraphAt, paragraphs } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { DEFAULT_SETTINGS, WritingBetterSettingTab } from './settings';
import type { WritingBetterSettings } from './settings';
import { dismiss, emptyStore, notesFor, putParagraph, removePath, renamePath } from './store';
import type { NoteStore, StoredNote } from './store';
import { NotesView, VIEW_TYPE } from './view';
import cardsJson from '../data/cards.json';
import familiesJson from '../data/families.json';
import spaceJson from '../data/space.json';

const SECRET = 'writing-better-api-key';
/** A paragraph shorter than this is not worth a model call when coaching a whole note. */
const MIN_WORDS = 12;

const fetcher: Fetcher = async (url, init) => {
  const res = await requestUrl({ url, method: init.method, headers: init.headers, body: init.body, throw: false });
  return { status: res.status, text: res.text };
};

interface Saved {
  settings?: Partial<WritingBetterSettings>;
  store?: NoteStore;
}

export default class WritingBetterPlugin extends Plugin {
  override settings: WritingBetterSettings = { ...DEFAULT_SETTINGS };
  private store: NoteStore = emptyStore();
  private data!: CoachData;
  private embedder!: Embedder;
  private statusText = '';
  private busy = false;
  /** The file the panel follows: the last Markdown file that was active. */
  private followed: TFile | null = null;

  override async onload(): Promise<void> {
    await this.loadSaved();
    const cards = cardsJson as Card[];
    this.data = { space: spaceJson, cards: new Map(cards.map((c) => [c.id, c])), families: familiesJson as Family[] };
    this.embedder = new Embedder(async () => {
      if ((await missingFiles(this.app.vault.adapter, this.modelDir())).length) throw new Error('Download the embedding model in Writing Better’s settings first.');
      return readModel(this.app.vault.adapter, this.modelDir());
    });
    this.register(() => this.embedder.dispose());

    this.registerView(VIEW_TYPE, (leaf) => new NotesView(leaf, {
      current: () => this.current(),
      status: () => this.statusText,
      coachParagraph: () => void this.coachAtCursor(),
      coachNote: () => void this.coachWholeNote(),
      reveal: (n) => this.reveal(n),
      dismiss: (path, id) => void this.update(dismiss(this.store, path, id)),
    }));
    this.registerEditorExtension(highlightExtension((path) => notesFor(this.store, path)));

    this.addRibbonIcon('message-square-text', 'Open writing notes', () => void this.openPanel());
    this.addCommand({ id: 'coach-paragraph', name: 'Coach this paragraph', editorCallback: () => void this.coachAtCursor() });
    this.addCommand({ id: 'coach-note', name: 'Coach this note', editorCallback: () => void this.coachWholeNote() });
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
    this.store = saved.store && typeof saved.store.byPath === 'object' ? saved.store : emptyStore();
  }

  private async persist(): Promise<void> {
    const { apiKey: _key, ...settings } = this.settings;
    await this.saveData({ settings, store: this.store } satisfies Saved);
  }

  async saveSettings(): Promise<void> {
    this.app.secretStorage.setSecret(SECRET, this.settings.apiKey);
    await this.persist();
  }

  private async update(next: NoteStore): Promise<void> {
    if (next === this.store) return;
    this.store = next;
    this.app.workspace.updateOptions();
    this.renderPanels();
    await this.persist();
  }

  // ---------------------------------------------------------------------------
  // The embedding model

  private modelDir(): string {
    return `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/model`;
  }

  async modelStatus(): Promise<string> {
    const missing = await missingFiles(this.app.vault.adapter, this.modelDir());
    if (!missing.length) return 'Installed.';
    const left = missing.reduce((s, f) => s + f.bytes, 0);
    return left === TOTAL_BYTES ? 'Not downloaded.' : `Incomplete: ${Math.round(left / 1e6)} MB still to download.`;
  }

  async downloadModel(): Promise<void> {
    const notice = new Notice('Downloading the embedding model…', 0);
    try {
      await downloadModel(this.app.vault.adapter, this.modelDir(), (done, f) => notice.setMessage(`Downloading ${f.path} (${Math.round(done / 1e6)} of ${Math.round(TOTAL_BYTES / 1e6)} MB done)…`));
      this.embedder.dispose();
      notice.setMessage('The embedding model is installed.');
    } finally {
      window.setTimeout(() => notice.hide(), 4000);
    }
  }

  // ---------------------------------------------------------------------------
  // Coaching

  private ports(): CoachPorts {
    const cfg = { baseUrl: this.settings.baseUrl, model: this.settings.model, fetcher, apiKey: this.settings.apiKey };
    return {
      chat: (messages, schema, maxTokens) => chatJson(cfg, messages, schema, maxTokens),
      embed: (text) => this.embedder.embed(text),
    };
  }

  /** The editor the owner is looking at, read before anything opens. */
  private editor(): { view: MarkdownView; editor: Editor; file: TFile } | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView)
      ?? this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === this.followed)
      ?? null;
    return view?.file ? { view, editor: view.editor, file: view.file } : null;
  }

  private async coachAtCursor(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = at.editor.getValue();
    const p = paragraphAt(text, at.editor.posToOffset(at.editor.getCursor()));
    if (!p) return void new Notice('Click inside a paragraph of prose first.');
    await this.run(at.file, [p], text);
  }

  private async coachWholeNote(): Promise<void> {
    const at = this.editor();
    if (!at) return void new Notice('Open a note first.');
    const text = at.editor.getValue();
    const ps = paragraphs(text).filter((p) => p.text.split(/\s+/).length >= MIN_WORDS);
    if (!ps.length) return void new Notice('This note has no paragraph long enough to coach.');
    await this.run(at.file, ps, text);
  }

  private async run(file: TFile, ps: Paragraph[], text: string): Promise<void> {
    if (this.busy) return void new Notice('Still coaching. Wait for it to finish.');
    this.busy = true;
    await this.openPanel();
    const ports = this.ports();
    let made = 0;
    let quiet = '';
    try {
      for (const [i, p] of ps.entries()) {
        this.setStatus(ps.length > 1 ? `Reading paragraph ${i + 1} of ${ps.length}…` : 'Reading…');
        const r = await coachParagraph(ports, this.data, { title: file.basename, before: p.before, paragraph: p.text });
        const now = Date.now();
        const stored: StoredNote[] = r.notes.map((n, k) => ({ ...n, id: `${now}-${i}-${k}`, paragraph: p.text, at: now }));
        made += stored.length;
        if (!stored.length) quiet = r.sayback;
        const current = this.app.vault.getAbstractFileByPath(file.path) ? await this.app.vault.cachedRead(file) : text;
        await this.update(putParagraph(this.store, file.path, current, p.text, stored));
      }
      this.setStatus(made ? `${made} ${made === 1 ? 'note' : 'notes'}.` : `Nothing to note. A reader’s sense of it: ${quiet}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.setStatus(`Stopped: ${message}`);
      new Notice(`Writing Better: ${message}`);
    } finally {
      this.busy = false;
    }
  }

  // ---------------------------------------------------------------------------
  // The panel

  private async openPanel(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf | null = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: false });
    await this.app.workspace.revealLeaf(leaf);
  }

  private follow(): void {
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
    if (file && file !== this.followed) {
      this.followed = file;
      this.statusText = '';
    }
    this.renderPanels();
  }

  private current(): { path: string; basename: string; text: string; notes: StoredNote[] } | null {
    const file = this.followed;
    if (!file) return null;
    const view = this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file);
    return { path: file.path, basename: file.basename, text: view?.editor.getValue() ?? '', notes: notesFor(this.store, file.path) };
  }

  private setStatus(text: string): void {
    this.statusText = text;
    this.renderPanels();
  }

  private renderPanels(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) if (leaf.view instanceof NotesView) leaf.view.render();
  }

  private reveal(n: StoredNote): void {
    const view = this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === this.followed);
    if (!view) return;
    const text = view.editor.getValue();
    const home = text.indexOf(n.paragraph);
    const from = home >= 0 && n.paragraph.includes(n.quote) ? home + n.paragraph.indexOf(n.quote) : text.indexOf(n.quote);
    if (from < 0) return;
    const range = { from: view.editor.offsetToPos(from), to: view.editor.offsetToPos(from + n.quote.length) };
    view.editor.setSelection(range.from, range.to);
    view.editor.scrollIntoView(range, true);
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
  }
}
