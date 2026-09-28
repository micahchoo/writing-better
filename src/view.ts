// The side panel: the followed note's Coachings, one group per paragraph in
// the order they stand in the text. It shows and asks; the plugin decides.
//
// Controls are built once, in `onOpen`, and never redrawn. Clicking into
// this panel makes it the active leaf, and a redraw between mousedown and
// mouseup destroys the element under the pointer: the browser then
// dispatches no click, and every action needed two (keep-writing's AskView
// had the same defect). The list redraws only when what it shows changed;
// selection, the cursor's paragraph and a flash are class toggles.

import { ItemView, Menu, setIcon } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import type { Level } from './cards';
import { groupsFor } from './marks';
import type { Coaching, StoredNote } from './store';

export const VIEW_TYPE = 'writing-better-notes';

export interface RunState {
  running: boolean;
  stopping: boolean;
  /** What is happening now, or what the last run came to. */
  text: string;
  done: number;
  total: number;
}

/** A row of the setup box: something missing before coaching can work. */
export interface Problem {
  label: string;
  detail: string;
  action: 'download' | 'recheck' | null;
}

export interface PanelHost {
  current(): { path: string; basename: string; text: string; coachings: Coaching[] } | null;
  run(): RunState;
  problems(): Problem[];
  active(): string | null;
  familyName(id: string): string;
  coachParagraph(): void;
  coachNote(): void;
  askAgain(paragraph: string): void;
  stop(): void;
  clearDone(): void;
  recheck(): void;
  download(): void;
  reveal(note: StoredNote): void;
  select(id: string | null): void;
  dismiss(id: string): void;
}

const LEVEL_LABEL: Record<Level, string> = { idea: 'Idea', structure: 'Structure', line: 'Line' };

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

  private nameEl: HTMLElement | null = null;
  private progressEl: HTMLElement | null = null;
  private progressText: HTMLElement | null = null;
  private progressFill: HTMLElement | null = null;
  private stopButton: HTMLButtonElement | null = null;
  private statusEl: HTMLElement | null = null;
  private setupEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  /** What the list and the setup box last drew. A redraw that would draw the same is skipped. */
  private drawn = '';
  private drawnSetup = '';
  /** The paragraph holding the editor's cursor, marked again after a redraw. */
  private here: string | null = null;
  /** Paragraphs whose group the writer folded, by the paragraph's coached text. */
  private folded = new Set<string>();

  override async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass('wb-panel');

    const head = root.createDiv({ cls: 'wb-head' });
    this.nameEl = head.createDiv({ cls: 'wb-title' });
    const bar = head.createDiv({ cls: 'wb-bar' });
    const coach = bar.createEl('button', { cls: 'mod-cta', text: 'Coach paragraph' });
    coach.addEventListener('click', () => this.host.coachParagraph());
    const whole = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Coach the whole note' } });
    setIcon(whole, 'messages-square');
    whole.addEventListener('click', () => this.host.coachNote());
    const more = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'More' } });
    setIcon(more, 'more-horizontal');
    more.addEventListener('click', (e) => {
      const menu = new Menu();
      menu.addItem((i) => i.setTitle('Coach the whole note').setIcon('messages-square').onClick(() => this.host.coachNote()));
      menu.addItem((i) => i.setTitle('Clear done notes').setIcon('check-check').onClick(() => this.host.clearDone()));
      menu.showAtMouseEvent(e);
    });

    this.progressEl = head.createDiv({ cls: 'wb-progress' });
    const line = this.progressEl.createDiv({ cls: 'wb-progress-line' });
    this.progressText = line.createDiv({ cls: 'wb-progress-text' });
    this.stopButton = line.createEl('button', { cls: 'wb-stop', text: 'Stop' });
    this.stopButton.addEventListener('click', () => this.host.stop());
    this.progressFill = this.progressEl.createDiv({ cls: 'wb-progress-track' }).createDiv({ cls: 'wb-progress-fill' });
    this.statusEl = head.createDiv({ cls: 'wb-status' });

    this.setupEl = root.createDiv({ cls: 'wb-setup' });
    this.listEl = root.createDiv({ cls: 'wb-list' });
    this.listEl.addEventListener('keydown', (e) => this.onKey(e));
    this.drawn = '';
    this.drawnSetup = '';
    this.render();
    this.host.recheck();
  }

  render(): void {
    const cur = this.host.current();
    this.nameEl?.setText(cur?.basename ?? '');
    this.renderRun();
    this.renderSetup();
    this.renderList(cur);
    this.markActive(this.host.active());
    this.markHere(this.here);
  }

  private renderRun(): void {
    const run = this.host.run();
    if (!this.progressEl || !this.statusEl) return;
    this.progressEl.toggleClass('is-hidden', !run.running);
    this.statusEl.toggleClass('is-hidden', run.running || !run.text);
    if (run.running) {
      this.progressText?.setText(run.text);
      this.progressFill?.setCssStyles({ width: `${run.total ? Math.round((100 * run.done) / run.total) : 0}%` });
      if (this.stopButton) {
        this.stopButton.disabled = run.stopping;
        this.stopButton.setText(run.stopping ? 'Stopping…' : 'Stop');
      }
    } else if (this.statusEl.getText() !== run.text) {
      this.statusEl.setText(run.text);
    }
  }

  private renderSetup(): void {
    const el = this.setupEl;
    if (!el) return;
    const problems = this.host.problems();
    const key = JSON.stringify(problems);
    if (key === this.drawnSetup) return;
    this.drawnSetup = key;
    el.empty();
    el.toggleClass('is-hidden', !problems.length);
    for (const p of problems) {
      const row = el.createDiv({ cls: 'wb-setup-row' });
      const words = row.createDiv({ cls: 'wb-setup-words' });
      words.createDiv({ cls: 'wb-setup-label', text: p.label });
      words.createDiv({ cls: 'wb-setup-detail', text: p.detail });
      if (p.action === 'download') row.createEl('button', { cls: 'mod-cta', text: 'Download' }).addEventListener('click', () => this.host.download());
      if (p.action === 'recheck') row.createEl('button', { text: 'Check again' }).addEventListener('click', () => this.host.recheck());
    }
  }

  private renderList(cur: ReturnType<PanelHost['current']>): void {
    const root = this.listEl;
    if (!root) return;
    const groups = cur ? groupsFor(cur.coachings, cur.text) : [];
    const key = JSON.stringify([cur?.path, groups.map((g) => [g.coaching.paragraph, g.coaching.sayback, g.from === null, g.notes.map((n) => [n.note.id, n.state])])]);
    if (key === this.drawn) return;
    this.drawn = key;
    root.empty();
    if (!cur) {
      root.createDiv({ cls: 'wb-empty', text: 'Open a note to see its notes.' });
      return;
    }
    if (!groups.length) {
      const empty = root.createDiv({ cls: 'wb-empty' });
      empty.createDiv({ text: 'Put your cursor in a paragraph, then choose Coach paragraph.' });
      empty.createDiv({ text: 'The coach reads it as a stranger would, says what it noticed, and names one edit to try. It never rewrites your words.' });
      return;
    }
    for (const g of groups) {
      const para = g.coaching.paragraph;
      const open = g.notes.filter((n) => n.state === 'open').length;
      const group = root.createDiv({ cls: 'wb-group' });
      group.dataset.paragraph = para;
      group.toggleClass('is-folded', this.folded.has(para));
      group.toggleClass('is-gone', g.from === null);

      const head = group.createDiv({ cls: 'wb-group-head' });
      const fold = head.createEl('button', { cls: 'wb-fold clickable-icon', attr: { 'aria-label': 'Fold', 'aria-expanded': String(!this.folded.has(para)) } });
      setIcon(fold, 'chevron-down');
      fold.addEventListener('click', () => {
        const now = !this.folded.has(para);
        if (now) this.folded.add(para);
        else this.folded.delete(para);
        group.toggleClass('is-folded', now);
        fold.setAttr('aria-expanded', String(!now));
      });
      const words = head.createDiv({ cls: 'wb-group-words' });
      // 0.1.0 kept no Sayback; the paragraph's opening says which one it is.
      if (g.coaching.sayback) words.createDiv({ cls: 'wb-sayback', text: g.coaching.sayback });
      else words.createDiv({ cls: 'wb-sayback is-opening', text: `${para.split(/\s+/).slice(0, 10).join(' ')}…` });
      words.createDiv({
        cls: 'wb-group-meta',
        text: g.from === null ? 'This paragraph is no longer in the note.' : open ? `${open} ${open === 1 ? 'note' : 'notes'}` : 'Reads well. Nothing to note.',
      });
      if (g.from !== null) {
        const again = head.createEl('button', { cls: 'wb-again clickable-icon', attr: { 'aria-label': 'Coach this paragraph again' } });
        setIcon(again, 'refresh-cw');
        again.addEventListener('click', () => this.host.askAgain(para));
      }

      const body = group.createDiv({ cls: 'wb-group-body' });
      for (const { note: n, state } of g.notes) this.drawNote(body, n, state);
    }
  }

  private drawNote(parent: HTMLElement, n: StoredNote, state: 'open' | 'rewritten' | 'gone'): void {
    const card = parent.createDiv({ cls: `wb-note is-${state === 'open' ? 'open' : 'done'}`, attr: { tabindex: '0' } });
    card.dataset.note = n.id;
    card.addEventListener('focus', () => this.host.select(n.id));

    const head = card.createDiv({ cls: 'wb-note-head' });
    const quote = head.createEl(state === 'open' ? 'a' : 'span', { cls: 'wb-note-quote', text: `“${n.quote}”`, attr: { title: n.quote } });
    if (state === 'open') quote.addEventListener('click', () => this.host.reveal(n));
    const x = head.createEl('button', { cls: 'wb-dismiss clickable-icon', attr: { 'aria-label': state === 'open' ? 'Dismiss this note' : 'Clear this note' } });
    setIcon(x, 'x');
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      this.host.dismiss(n.id);
    });

    if (state !== 'open') {
      const done = card.createDiv({ cls: 'wb-note-done' });
      setIcon(done.createSpan({ cls: 'wb-note-done-icon' }), 'check');
      done.createSpan({ text: state === 'rewritten' ? 'Rewritten' : 'The paragraph is gone' });
      card.createDiv({ cls: 'wb-note-move', text: n.move });
      return;
    }
    card.createDiv({ cls: 'wb-note-diagnosis', text: n.diagnosis });
    card.createDiv({ cls: 'wb-note-move', text: n.move });
    if (n.check) {
      const check = card.createEl('details', { cls: 'wb-note-check' });
      check.createEl('summary', { text: 'How to tell it worked' });
      check.createDiv({ text: n.check });
    }
    const foot = card.createDiv({ cls: 'wb-note-foot' });
    foot.createSpan({ cls: `wb-level is-${n.level}`, text: LEVEL_LABEL[n.level] });
    foot.createSpan({ text: this.host.familyName(n.family) });
  }

  private notes(): HTMLElement[] {
    return Array.from(this.listEl?.querySelectorAll<HTMLElement>('.wb-group:not(.is-folded) .wb-note') ?? []);
  }

  private onKey(e: KeyboardEvent): void {
    const card = e.target instanceof HTMLElement && e.target.hasClass('wb-note') ? e.target : null;
    if (!card) return;
    const all = this.notes();
    const i = all.indexOf(card);
    const id = card.dataset.note ?? '';
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      all[e.key === 'ArrowDown' ? Math.min(i + 1, all.length - 1) : Math.max(i - 1, 0)]?.focus();
    } else if (e.key === 'Enter') {
      const cur = this.host.current();
      const n = cur?.coachings.flatMap((c) => c.notes).find((x) => x.id === id);
      if (n && card.hasClass('is-open')) this.host.reveal(n);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      (all[i + 1] ?? all[i - 1])?.focus();
      this.host.dismiss(id);
    } else {
      return;
    }
    e.preventDefault();
  }

  /** Mark the selected note, without a redraw. */
  markActive(id: string | null): void {
    for (const el of this.notes()) el.toggleClass('is-active', el.dataset.note === id);
  }

  /** Mark the group of the paragraph holding the cursor, without a redraw. */
  markHere(paragraph: string | null): void {
    this.here = paragraph;
    for (const el of Array.from(this.listEl?.querySelectorAll<HTMLElement>('.wb-group') ?? [])) el.toggleClass('is-here', el.dataset.paragraph === paragraph);
  }

  /** Bring a note into view and flash it: the writer clicked its Quote in the editor. */
  showNote(id: string): void {
    const card = Array.from(this.listEl?.querySelectorAll<HTMLElement>('.wb-note') ?? []).find((el) => el.dataset.note === id);
    if (!card) return;
    const group = card.closest<HTMLElement>('.wb-group');
    if (group?.hasClass('is-folded')) {
      group.removeClass('is-folded');
      if (group.dataset.paragraph) this.folded.delete(group.dataset.paragraph);
      group.querySelector('.wb-fold')?.setAttr('aria-expanded', 'true');
    }
    this.markActive(id);
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card.removeClass('is-flash');
    window.requestAnimationFrame(() => card.addClass('is-flash'));
    card.addEventListener('animationend', () => card.removeClass('is-flash'), { once: true });
  }
}
