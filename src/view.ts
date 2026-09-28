// The side panel: the active note's notes, in the order their Quotes appear.
// It shows and asks; the plugin decides.

import { ItemView, setIcon } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import { anchor } from './store';
import type { StoredNote } from './store';

export const VIEW_TYPE = 'writing-better-notes';

export interface PanelHost {
  /** The file the panel follows, its text, and its notes. */
  current(): { path: string; basename: string; text: string; notes: StoredNote[] } | null;
  status(): string;
  coachParagraph(): void;
  coachNote(): void;
  reveal(note: StoredNote): void;
  dismiss(path: string, id: string): void;
}

export class NotesView extends ItemView {
  constructor(leaf: WorkspaceLeaf, private host: PanelHost) {
    super(leaf);
  }

  override getViewType(): string {
    return VIEW_TYPE;
  }

  override getDisplayText(): string {
    return 'Writing notes';
  }

  override getIcon(): string {
    return 'message-square-text';
  }

  private statusEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  /** What the list last drew. A redraw that would draw the same thing is skipped. */
  private drawn = '';

  override async onOpen(): Promise<void> {
    // The buttons are built once and never redrawn. Clicking into this panel
    // makes it the active leaf, and a redraw between mousedown and mouseup
    // destroys the element under the pointer: the browser then dispatches no
    // click, and every action needed two (keep-writing's AskView had the same
    // defect).
    const root = this.contentEl;
    root.empty();
    root.addClass('wb-panel');
    const bar = root.createDiv({ cls: 'wb-bar' });
    bar.createEl('button', { text: 'Coach this paragraph' }).addEventListener('click', () => this.host.coachParagraph());
    bar.createEl('button', { text: 'Coach this note' }).addEventListener('click', () => this.host.coachNote());
    this.statusEl = root.createDiv({ cls: 'wb-status' });
    this.listEl = root.createDiv({ cls: 'wb-list' });
    this.drawn = '';
    this.render();
  }

  render(): void {
    const statusEl = this.statusEl;
    const root = this.listEl;
    if (!statusEl || !root) return;
    const status = this.host.status();
    if (statusEl.getText() !== status) statusEl.setText(status);

    const cur = this.host.current();
    const placed = cur ? cur.notes.map((n) => ({ n, at: anchor(n, cur.text) })).sort((a, b) => (a.at?.from ?? Infinity) - (b.at?.from ?? Infinity)) : [];
    const key = JSON.stringify([cur?.path, placed.map(({ n, at }) => [n.id, at?.from ?? null])]);
    if (key === this.drawn) return;
    this.drawn = key;
    root.empty();
    if (!cur) {
      root.createDiv({ cls: 'wb-empty', text: 'Open a note to see its notes.' });
      return;
    }
    if (!cur.notes.length) {
      root.createDiv({ cls: 'wb-empty', text: `No notes on ${cur.basename}. Click inside a paragraph and coach it.` });
      return;
    }
    for (const { n, at } of placed) {
      const card = root.createDiv({ cls: at ? 'wb-note' : 'wb-note is-stale' });
      const head = card.createDiv({ cls: 'wb-note-head' });
      const quote = head.createEl('a', { cls: 'wb-note-quote', text: `“${n.quote}”` });
      if (at) quote.addEventListener('click', () => this.host.reveal(n));
      const x = head.createEl('button', { cls: 'wb-dismiss clickable-icon', attr: { 'aria-label': 'Dismiss this note' } });
      setIcon(x, 'x');
      x.addEventListener('click', () => this.host.dismiss(cur.path, n.id));
      card.createDiv({ cls: 'wb-note-diagnosis', text: n.diagnosis });
      card.createDiv({ cls: 'wb-note-move', text: n.move });
      if (n.check) card.createDiv({ cls: 'wb-note-check', text: `Check: ${n.check}` });
      const foot = card.createDiv({ cls: 'wb-note-foot', text: n.source === 'own' ? n.family : n.source });
      if (!at) foot.setText('These words are no longer in the note.');
    }
  }
}
