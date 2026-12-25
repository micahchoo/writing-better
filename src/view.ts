// The side panel: the followed note's Coachings, one group per paragraph in
// the order they stand in the text. It shows and asks; the plugin decides.
//
// Controls are built once, in `onOpen`, and never redrawn. Clicking into
// this panel makes it the active leaf, and a redraw between mousedown and
// mouseup destroys the element under the pointer: the browser then
// dispatches no click, and every action needed two (keep-writing's AskView
// had the same defect). A group redraws only when what it shows changed, so
// typing in a long note redraws one paragraph's group and no more;
// selection, the cursor's paragraph and a flash are class toggles.

import { ItemView, Menu, Scope, setIcon } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import { Argument } from './argument';
import type { ArgumentState } from './argument';
import type { Level } from './cards';
import { KindOfNote } from './kind-of-note';
import { modelNote } from './llm';
import { wholeParagraph } from './locate';
import { groupStatus, groupsFor, wholesFor } from './marks';
import type { Group, ShownPlace, Whole } from './marks';
import { coachingKey } from './merge';
import { rootOf } from './objection';
import { changeIn } from './outline';
import { cardOfKind } from './own-cards';
import type { OwnCards } from './own-cards';
import { describeSkipped, partsNow } from './piece';
import { asideNotes, describeDone, describeRemoval, describeReturn, donePart, shorten } from './store';
import { guardSecondPress } from './second-press';
import { Still } from './still';
import type { Coaching, NoteState, Removal, StoredNote } from './store';
import type { Rewritten } from './traces';

export const VIEW_TYPE = 'writing-better-notes';
/** This many headings that are no cards are named, so that the notes stay on the screen. */
const LEFT_NAMED = 3;

export interface RunState {
  running: boolean;
  /** What is happening now, or what the last run came to. */
  text: string;
  done: number;
  total: number;
  /** What a long run sends. */
  more: string;
  /** The short form of that, for the head that stays in view, and how long the rest takes. */
  left: string;
  /** What the writer asked for meanwhile. */
  next: string;
  /** What was asked for beside a long run and went wrong. It stays when the run is over. */
  beside: string;
  /** The run over the note on the screen left paragraphs that nobody read. */
  hasLeft: boolean;
  /** The note that the writer argues with (`rootOf`), if nothing else is under way. While its field is on the screen, the card says how it goes. */
  about?: string;
}

/** What the button for the whole piece would do. */
export interface PieceOffer {
  canRead: boolean;
  /** What is sent and to where, or why the piece cannot be read. */
  line: string;
  /** Names the prose as it is now. */
  mark: string;
}

/** The note with the writer's own cards. */
export interface CardsLine {
  /** The name of the button that opens it. */
  name: string;
  line: string;
  isHere: boolean;
  /** The ones that are not used. */
  left: OwnCards['left'];
}

/** A row above the notes: something missing before coaching can work, or a file that needs the writer. */
export interface Problem {
  label: string;
  detail: string;
  action: 'choose' | 'recheck' | 'look' | 'hide' | 'old';
  /** For `choose`: the models that the server has. */
  choices?: string[];
  /** The file it is about. */
  path?: string;
}

export interface PanelHost {
  /** `text` is null while the note is read or opened. */
  current(): { path: string; basename: string; text: string | null; coachings: Coaching[] } | null;
  run(): RunState;
  problems(): Problem[];
  active(): string | null;
  familyName(id: string): string;
  coachParagraph(): void;
  coachNote(): void;
  /** Null while the note is read or opened. */
  pieceOffer(): PieceOffer | null;
  readPiece(): void;
  /** Null when the writer uses no cards of their own. */
  cards(): CardsLine | null;
  openCards(): void;
  stopCards(): void;
  /** Show all the text that `readPiece` would send. */
  showSent(): void;
  dismissReading(key: string): void;
  /** Go to one of its parts. */
  revealPart(reading: Whole, part: number): void;
  /** Take away the lines that were read before the last edit of this Coaching's paragraph. */
  forgetBefore(key: string): void;
  askAgain(paragraph: string): void;
  stop(): void;
  stopArgument(root: string): void;
  /** Coach what the last run left. */
  coachLeft(): void;
  /** Is this paragraph under way or in line? By its coached text, or as it stands now. */
  turnOf(paragraph: string, now: string | null): 'now' | 'next' | null;
  clearDone(): void;
  recheck(): void;
  useModel(name: string): void;
  openOld(): void;
  keepOld(): void;
  /** Try the files of the saved notes again. */
  look(): void;
  hideTrouble(path: string): void;
  /** `place`: which of its places; without it the first that stands. */
  reveal(note: StoredNote, place?: number): void;
  /** Other notes in which the writer rewrote words for a note of this Family. */
  elsewhere(family: string): Rewritten[];
  openRewritten(r: Rewritten, event: MouseEvent): void;
  select(id: string | null): void;
  dismiss(id: string): void;
  /** The note was withdrawn after the writer said why it is wrong. */
  isOff(id: string): boolean;
  argument(note: StoredNote): ArgumentState;
  /** Notes that are not here any more, against which the writer typed words that are not sent. */
  leftWords(): StoredNote[];
  dropWords(root: string): void;
  /** By `rootOf`, so that the words outlive a redraw, the panel and a move of the file. */
  typeWords(root: string, words: string): void;
  openArgument(root: string, isOpen: boolean): void;
  argue(id: string): void;
  removeArgument(id: string): void;
  /** The newest thing the writer removed from this note, which `undo` brings back. */
  removal(): Removal | null;
  /** True while that removal is recent enough to offer its undo in the open. */
  offersUndo(): boolean;
  undo(): void;
  hideUndo(): void;
  /** Newer notes that an undone coaching took out, which `takeNewer` brings back. */
  newer(): Removal | null;
  takeNewer(): void;
}

/** One group as it stands in the list. The kinds of its open notes change without a redraw. */
interface Drawn {
  key: string;
  el: HTMLElement;
  kinds: [family: string, kind: KindOfNote][];
  boxes: Argument[];
  /** Says on the group if its paragraph is in line. */
  turn?: (now: string | null) => void;
}

/** What can have the focus in a card or a group, and has it again when that is drawn anew. */
const HOLDS_FOCUS = ['.wb-note-check summary', '.wb-elsewhere-button', '.wb-elsewhere-place', '.wb-note-place', '.wb-note-quote', '.wb-dismiss', '.wb-asides-button', '.wb-fold', '.wb-again'];

const LEVEL_LABEL: Record<Level, string> = { idea: 'Idea', structure: 'Structure', line: 'Line' };

export class NotesView extends ItemView {
  constructor(leaf: WorkspaceLeaf, private host: PanelHost) {
    super(leaf);
    // Obsidian takes Ctrl+Enter for the link under the cursor of the editor, before the panel sees the key.
    this.scope = new Scope(this.app.scope);
    this.scope.register(['Mod'], 'Enter', (e) => {
      const at = this.listEl?.ownerDocument.activeElement;
      const box = [...this.boxes.values()].find(({ box: b }) => b.isField(at ?? null))?.box;
      // Obsidian asks here before the plugin's own guard hears the key.
      if (e.repeat) return box || at?.hasClass('wb-elsewhere-place') ? false : undefined;
      if (box) {
        box.pressSend();
        return false;
      }
      if (!at?.hasClass('wb-elsewhere-place')) return;
      at.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: e.ctrlKey, metaKey: e.metaKey }));
      return false;
    });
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
  private progressMore: HTMLElement | null = null;
  private progressLeft: HTMLElement | null = null;
  private nextEl: HTMLElement | null = null;
  private besideEl: HTMLElement | null = null;
  private leftButton: HTMLElement | null = null;
  private still: Still | null = null;
  private statusEl: HTMLElement | null = null;
  private undoEl: HTMLElement | null = null;
  private undoText: HTMLElement | null = null;
  private setupEl: HTMLElement | null = null;
  private cardsEl: HTMLElement | null = null;
  /** The writer asked for the name of each heading that is not used. */
  private isAllLeft = false;
  private pieceEl: HTMLElement | null = null;
  private pieceButton: HTMLButtonElement | null = null;
  private pieceLine: HTMLElement | null = null;
  private sentButton: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private olderEl: HTMLElement | null = null;
  /** What each group last drew, by its Coaching: two computers can each have coached one paragraph. A redraw that would draw the same is skipped. */
  private drawn = new Map<string, Drawn>();
  /** The note the list shows; null when it shows none. */
  private drawnPath: string | null = null;
  private drawnSetup = '';
  /** The note that the panel was last drawn for. */
  private shownPath: string | null = null;
  /** The paragraph holding the editor's cursor, marked again after a redraw. */
  private here: string | null = null;
  /** Paragraphs whose group the writer folded, by the paragraph's coached text. */
  private folded = new Set<string>();
  /** Coachings of which the writer asked what else the reader noticed. */
  private asked = new Set<string>();
  /** Notes of which the writer asked where else that kind was rewritten. */
  private askedElsewhere = new Set<string>();
  /** Notes of which "How to tell it worked" is open. */
  private openChecks = new Set<string>();
  /** Where the writer argues with a note, by `rootOf`. Made once and moved to each new card, so that no redraw takes the words, the cursor or the focus. */
  private boxes = new Map<string, { box: Argument; note: StoredNote }>();

  override async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass('wb-panel');
    // So that a click on any words of the panel keeps the focus, and the undo key, here.
    root.tabIndex = -1;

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
    more.addEventListener('click', (e) => this.moreMenu().showAtMouseEvent(e));
    guardSecondPress(this.contentEl);

    this.progressEl = head.createDiv({ cls: 'wb-progress' });
    const line = this.progressEl.createDiv({ cls: 'wb-progress-line' });
    this.progressText = line.createDiv({ cls: 'wb-progress-text' });
    line.createEl('button', { cls: 'wb-stop', text: 'Stop' }).addEventListener('click', (e) => {
      // The second press of a double click that started the run can fall here.
      if (e.detail < 2) this.host.stop();
    });
    this.progressFill = this.progressEl.createDiv({ cls: 'wb-progress-track' }).createDiv({ cls: 'wb-progress-fill' });
    this.nextEl = this.progressEl.createDiv({ cls: 'wb-progress-next', attr: { role: 'status' } });
    this.progressLeft = this.progressEl.createDiv({ cls: 'wb-progress-more' });
    // The region is always there, so that a screen reader tells what comes into it.
    this.statusEl = head.createDiv({ attr: { role: 'status' } }).createDiv({ cls: 'wb-status' });
    this.leftButton = head.createEl('button', { cls: 'wb-left is-hidden', text: 'Coach what is left' });
    this.leftButton.addEventListener('click', () => {
      this.contentEl.focus({ preventScroll: true });
      this.host.coachLeft();
    });
    this.besideEl = head.createDiv({ cls: 'wb-status wb-beside is-hidden', attr: { role: 'status' } });

    this.undoEl = head.createDiv({ cls: 'wb-undo is-hidden' });
    this.undoText = this.undoEl.createDiv({ cls: 'wb-undo-text', attr: { role: 'status' } });
    const undo = this.undoEl.createEl('button', { cls: 'wb-undo-button', text: 'Undo' });
    undo.addEventListener('click', () => this.host.undo());
    const hide = this.undoEl.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Hide. You can still bring this back from the more menu' } });
    setIcon(hide, 'x');
    hide.addEventListener('click', () => this.host.hideUndo());

    const above = root.createDiv();
    // Not in the head, which stays in view: there it would cover the notes for the whole run.
    this.progressMore = root.createDiv({ cls: 'wb-progress-more is-sent is-hidden' });
    this.setupEl = root.createDiv({ cls: 'wb-setup' });
    this.cardsEl = root.createDiv({ cls: 'wb-cards is-hidden' });
    this.cardsEl.createEl('button', { cls: 'wb-cards-open' }).addEventListener('click', () => this.host.openCards());
    this.cardsEl.createDiv({ cls: 'wb-piece-line' });
    this.cardsEl.createDiv({ cls: 'wb-piece-line' });
    this.cardsEl.createEl('button', { cls: 'wb-cards-all' }).addEventListener('click', () => {
      this.isAllLeft = !this.isAllLeft;
      this.renderCards();
    });
    this.cardsEl.createEl('button', { cls: 'wb-cards-stop', text: 'Stop using these cards' }).addEventListener('click', () => {
      this.host.stopCards();
      this.contentEl.focus({ preventScroll: true });
    });
    this.pieceEl = root.createDiv({ cls: 'wb-piece' });
    this.pieceButton = this.pieceEl.createEl('button', { text: 'Read the whole piece' });
    this.pieceButton.addEventListener('click', () => this.host.readPiece());
    this.pieceLine = this.pieceEl.createDiv({ cls: 'wb-piece-line' });
    this.sentButton = this.pieceEl.createEl('button', { cls: 'wb-piece-sent', text: 'Show the text that goes' });
    this.sentButton.addEventListener('click', () => this.host.showSent());
    this.hintEl = root.createDiv({ cls: 'wb-before-hint is-hidden', text: 'Which line is nearer to what you meant? The model can read one text in two ways, so a difference does not prove that your edit made it.' });
    this.listEl = root.createDiv({ cls: 'wb-list', attr: { tabindex: '-1' } });
    this.listEl.addEventListener('keydown', (e) => this.onKey(e));
    this.olderEl = root.createDiv({ cls: 'wb-older is-hidden' });
    this.still = new Still(root, above, root.createDiv());
    this.register(() => this.still?.close());
    root.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || !this.host.removal()) return;
      // There it takes back the typing.
      if ((e.target as Node).instanceOf(HTMLTextAreaElement)) return;
      e.preventDefault();
      this.host.undo();
    });
    this.drawn.clear();
    this.drawnPath = null;
    this.drawnSetup = '';
    this.render();
    this.host.recheck();
  }

  render(): void {
    const path = this.host.current()?.path ?? null;
    if (this.still && path === this.shownPath) return this.still.keep(() => this.draw());
    // Another note has nothing that could stay where it was.
    this.shownPath = path;
    this.still?.letGo();
    this.draw();
  }

  private draw(): void {
    const cur = this.host.current();
    this.nameEl?.setText(cur?.basename ?? '');
    this.renderSetup();
    this.renderCards();
    const offer = this.host.pieceOffer();
    this.renderPiece(offer, cur?.coachings.some((c) => c.piece) ?? false);
    this.renderList(cur, offer?.mark ?? '');
    // After the cards: which of them is on the screen decides where the run is told.
    this.renderRun();
    this.renderUndo();
    this.markActive(this.host.active());
    this.markHere(this.here);
  }

  /** The cards of the writer go with each paragraph, so it says that before. */
  private renderCards(): void {
    const el = this.cardsEl;
    const cards = this.host.cards();
    el?.toggleClass('is-hidden', !cards);
    if (!el || !cards) return;
    const [open, line, left, all, stop] = Array.from(el.children) as HTMLElement[];
    if (open?.getText() !== cards.name) open?.setText(cards.name);
    open?.toggleClass('is-hidden', !cards.isHere);
    if (line?.getText() !== cards.line) line?.setText(cards.line);
    const more = cards.left.length - LEFT_NAMED;
    const isAll = more > 0 && this.isAllLeft;
    const said = !cards.left.length ? '' : isAll ? `Not used: ${cards.left.map((l) => `“${l.name}”, because ${l.why}`).join('; ')}.`
      : `Not used: ${cards.left.slice(0, LEFT_NAMED).map((l) => `“${shorten(l.name)}”, because ${l.why}`).join('; ')}${more > 0 ? `; and ${more} more` : ''}.`;
    if (left?.getText() !== said) left?.setText(said);
    left?.toggleClass('is-hidden', !said);
    const press = isAll ? `Name only ${LEFT_NAMED}` : `Name all ${cards.left.length}`;
    if (all?.getText() !== press) all?.setText(press);
    all?.toggleClass('is-hidden', more <= 0);
    stop?.toggleClass('is-hidden', cards.isHere);
  }

  /** What would be sent stands beside the button before it is pressed. */
  private renderPiece(offer: PieceOffer | null, wasRead: boolean): void {
    this.pieceEl?.toggleClass('is-hidden', !offer);
    if (!offer || !this.pieceButton) return;
    this.pieceButton.disabled = !offer.canRead || this.host.run().running;
    const name = wasRead ? 'Read the whole piece again' : 'Read the whole piece';
    this.sentButton?.toggleClass('is-hidden', !offer.canRead);
    if (this.pieceButton.getText() !== name) this.pieceButton.setText(name);
    const line = `${offer.canRead && !wasRead ? 'Gives one line on what each part tells a reader. ' : ''}${offer.line}`;
    if (this.pieceLine?.getText() !== line) this.pieceLine?.setText(line);
  }

  private moreMenu(): Menu {
    const menu = new Menu();
    const cur = this.host.current();
    const done = cur && cur.text !== null ? donePart(cur.coachings, cur.text) : null;
    const clear = done === null ? 'Clear done notes' : done.length ? `Clear ${describeDone(done)}` : 'No done notes to clear';
    const last = this.host.removal();
    const newer = this.host.newer();
    menu.addItem((i) => i.setTitle('Coach the whole note').setIcon('messages-square').onClick(() => this.host.coachNote()));
    menu.addItem((i) => i.setTitle(clear).setIcon('check-check').setDisabled(done?.length === 0).onClick(() => this.fromMenu(() => this.host.clearDone())));
    if (last) menu.addItem((i) => i.setTitle(`Bring back ${describeReturn(last)}`).setIcon('undo-2').onClick(() => this.fromMenu(() => this.host.undo())));
    if (newer) menu.addItem((i) => i.setTitle(`Bring back ${describeReturn(newer)}`).setIcon('redo-2').onClick(() => this.fromMenu(() => this.host.takeNewer())));
    return menu;
  }

  /** A menu takes the focus with it when it closes. Keep it here, for the undo key. */
  private fromMenu(act: () => void): void {
    this.contentEl.focus({ preventScroll: true });
    act();
  }

  /** What was just removed, and the way back, where the writer is looking. */
  private renderUndo(): void {
    // During a run the writer goes on working, so what they removed is offered. What the run itself replaces comes when it is over.
    const removal = this.host.offersUndo() ? this.host.removal() : null;
    const last = removal?.how === 'replaced' && this.host.run().running && !this.saysInCard() ? null : removal;
    if (!last && this.undoEl?.contains(this.undoEl.ownerDocument.activeElement)) this.contentEl.focus({ preventScroll: true });
    this.undoEl?.toggleClass('is-hidden', !last);
    const text = last ? describeRemoval(last) : '';
    if (this.undoText?.getText() !== text) this.undoText?.setText(text);
  }

  private renderRun(): void {
    const run = this.host.run();
    if (!this.progressEl || !this.statusEl) return;
    // Nothing moves up here while the writer looks at the card.
    if (this.saysInCard()) return;
    this.progressEl.toggleClass('is-hidden', !run.running);
    this.statusEl.toggleClass('is-hidden', run.running || !run.text);
    this.leftButton?.toggleClass('is-hidden', run.running || !run.hasLeft);
    this.besideEl?.toggleClass('is-hidden', !run.beside);
    if (this.besideEl?.getText() !== run.beside) this.besideEl?.setText(run.beside);
    for (const [el, text] of [[this.nextEl, run.next], [this.progressLeft, run.left], [this.progressMore, run.more]] as const) {
      if (el?.getText() !== text) el?.setText(text);
      el?.toggleClass('is-hidden', !text);
    }
    if (run.running) {
      this.progressText?.setText(run.text);
      // The next result can have the same words, and is told too.
      this.statusEl.setText('');
      this.progressFill?.setCssStyles({ width: `${run.total ? Math.round((100 * run.done) / run.total) : 0}%` });
    } else if (this.statusEl.getText() !== run.text) {
      this.statusEl.setText(run.text);
    }
  }

  /** The card on the screen tells how the argument goes. */
  saysInCard(): boolean {
    const { running, about } = this.host.run();
    return running && about !== undefined && this.isArguing(about);
  }

  /** Is the field on this note on the screen? */
  isArguing = (root: string): boolean => this.boxes.get(root)?.box.isInUse ?? false;

  private renderSetup(): void {
    const el = this.setupEl;
    if (!el) return;
    const problems = this.host.problems();
    const key = JSON.stringify(problems);
    if (key === this.drawnSetup) return;
    this.drawnSetup = key;
    // A model picked but not yet used must outlive this redraw: the first in the list can be one that sends the text away.
    const old = el.querySelector('select');
    const picked = old?.value ?? '';
    const hadFocus = old !== null && old === old.ownerDocument.activeElement;
    el.empty();
    el.toggleClass('is-hidden', !problems.length);
    for (const p of problems) {
      const row = el.createDiv({ cls: 'wb-setup-row' });
      const words = row.createDiv({ cls: 'wb-setup-words' });
      words.createDiv({ cls: 'wb-setup-label', text: p.label });
      words.createDiv({ cls: 'wb-setup-detail', text: p.detail });
      if (p.action === 'choose') {
        const choices = p.choices ?? [];
        const named = (id: string) => (modelNote(id) ? `${id} (${modelNote(id)})` : id);
        const [only] = choices;
        if (only !== undefined && choices.length === 1) {
          words.createDiv({ cls: 'wb-only-model', text: named(only) });
          row.createEl('button', { cls: 'mod-cta', text: 'Use this model' }).addEventListener('click', () => this.host.useModel(only));
          continue;
        }
        const list = row.createEl('select', { cls: 'dropdown wb-models', attr: { 'aria-label': 'Model' } });
        list.createEl('option', { value: '', text: 'Choose a model' });
        for (const id of choices) list.createEl('option', { value: id, text: named(id) });
        list.value = choices.includes(picked) ? picked : '';
        const use = row.createEl('button', { cls: 'mod-cta', text: 'Use this model' });
        use.disabled = !list.value;
        list.addEventListener('change', () => { use.disabled = !list.value; });
        use.addEventListener('click', () => { if (list.value) this.host.useModel(list.value); });
        if (hadFocus) list.focus();
      }
      if (p.action === 'old') {
        row.createEl('button', { text: 'Open folder' }).addEventListener('click', () => this.host.openOld());
        row.createEl('button', { text: 'Hide' }).addEventListener('click', () => this.host.keepOld());
      }
      if (p.action === 'recheck') row.createEl('button', { text: 'Check again' }).addEventListener('click', () => this.host.recheck());
      if (p.action === 'look') row.createEl('button', { text: 'Check again' }).addEventListener('click', () => this.host.look());
      if (p.action === 'hide') row.createEl('button', { text: 'Got it' }).addEventListener('click', () => this.host.hideTrouble(p.path ?? ''));
    }
  }

  private renderList(cur: ReturnType<PanelHost['current']>, mark: string): void {
    const root = this.listEl;
    if (!root) return;
    const path = cur?.path ?? null;
    if (cur && cur.text === null) {
      // Being read: keep what stands, unless it is another note's.
      if (path !== this.drawnPath) {
        this.emptyList(root, path);
        this.hintEl?.addClass('is-hidden');
        this.olderEl?.addClass('is-hidden');
      }
      return;
    }
    const groups = cur && cur.text !== null ? groupsFor(cur.coachings, cur.text, (id) => this.host.isOff(id)) : [];
    const wholes = cur && cur.text !== null ? wholesFor(cur.coachings) : [];
    const left = cur && cur.text !== null ? this.host.leftWords() : [];
    this.hintEl?.toggleClass('is-hidden', !groups.some((g) => g.coaching.was?.length));
    this.renderOlder(groups.filter((g) => !g.coaching.asides && !g.coaching.carried && g.from !== null).length);
    if (!groups.length && !wholes.length && !left.length) {
      if (path === this.drawnPath && root.firstElementChild?.hasClass('wb-empty')) return;
      const refocus = this.keepFocus(root);
      this.emptyList(root, path);
      refocus();
      const empty = root.createDiv({ cls: 'wb-empty' });
      if (!cur) {
        empty.setText('Open a note to see its notes.');
        return;
      }
      empty.createDiv({ text: 'Put your cursor in a paragraph, then choose Coach paragraph. To see what each part of the note tells a reader, read the whole piece.' });
      empty.createDiv({ text: 'The coach reads it as a stranger would, says what it noticed, and names one edit to try. It never rewrites your words.' });
      return;
    }
    if (path !== this.drawnPath || !this.drawn.size) this.emptyList(root, path);
    const refocus = this.keepFocus(root);
    const stale = new Map(this.drawn);
    this.drawn.clear();
    const items: { id: string; key: string; draw: () => Omit<Drawn, 'key'> }[] = [
      ...wholes.map((w) => {
        const isChanged = w.piece.mark !== mark;
        const isHere = partsNow(w.piece.parts, cur?.text ?? '').map((at) => at !== null);
        return { id: coachingKey(w), key: JSON.stringify([isChanged, isHere]), draw: () => ({ el: this.drawWhole(w, isChanged, isHere), kinds: [], boxes: [] }) };
      }),
      ...groups.map((g) => ({ id: coachingKey(g.coaching), key: JSON.stringify([g.coaching.sayback, g.isChanged, g.coaching.was?.map((l) => l.key), groupStatus(g), g.coaching.unshown, g.notes.map((n) => [n.note.id, n.state, n.isOff, n.places?.map((p) => [p.nth, p.at !== null])]), g.asides.map((n) => [n.note.id, n.state])]), draw: () => this.drawGroup(g) })),
    ];
    // Above what is said of the same paragraph now: there the writer was typing.
    for (const n of left) {
      const from = wholeParagraph(cur?.text ?? '', n.paragraph)?.from;
      const at = from === undefined ? -1 : groups.findIndex((g) => g.from === from);
      const next = at < 0 ? undefined : groups[at];
      const place = next ? items.findIndex((i) => i.id === coachingKey(next.coaching)) : items.length;
      items.splice(place, 0, { id: `words ${n.id}`, key: '', draw: () => this.drawWords(n) });
    }
    const els = items.map(({ id, key, draw }) => {
      const was = stale.get(id);
      const now = was?.key === key ? was : { key, ...draw() };
      if (was === now) stale.delete(id);
      this.drawn.set(id, now);
      return now.el;
    });
    for (const { el } of stale.values()) el.remove();
    for (const [i, el] of els.entries()) if (root.children[i] !== el) root.insertBefore(el, root.children[i] ?? null);
    for (const { kinds } of this.drawn.values()) for (const [family, kind] of kinds) kind.show(this.host.elsewhere(family));
    for (const { boxes } of this.drawn.values()) for (const box of boxes) box.show();
    for (const g of groups) this.drawn.get(coachingKey(g.coaching))?.turn?.(g.now);
    refocus();
  }

  /** Silence would say that nothing was left out, and of these nobody knows. */
  private renderOlder(n: number): void {
    this.olderEl?.toggleClass('is-hidden', !n);
    const text = n ? `${n === 1 ? 'One paragraph was' : `${n} paragraphs were`} coached by version 0.7.0 or earlier. It did not keep what else the reader noticed. To see that, coach a paragraph again.` : '';
    if (this.olderEl?.getText() !== text) this.olderEl?.setText(text);
  }

  private emptyList(root: HTMLElement, path: string | null): void {
    root.empty();
    this.drawn.clear();
    if (path !== this.drawnPath) {
      this.openChecks.clear();
      this.boxes.clear();
    }
    this.drawnPath = path;
  }

  /**
   * A redraw can destroy the element that has the focus, and the keys go with
   * it. Afterwards the same thing in the new card has it. If the note is gone,
   * the one after it has it, so Delete can be pressed again. A mouse click on
   * its × leaves it on the list, where the undo key still works.
   */
  private keepFocus(root: HTMLElement): () => void {
    const held = root.contains(root.ownerDocument.activeElement) ? root.ownerDocument.activeElement as HTMLElement : null;
    if (!held || held === root) return () => {};
    const order = this.notes().map((el) => el.dataset.note);
    const at = held.hasClass('wb-note') ? order.indexOf(held.dataset.note) : -1;
    const part = HOLDS_FOCUS.find((sel) => held.matches(sel));
    const place = held.closest<HTMLElement>('.wb-note, .wb-group');
    const same = () => (part && place ? Array.from(root.querySelectorAll<HTMLElement>('.wb-note, .wb-group'))
      .filter((el) => el.dataset.note === place.dataset.note && el.dataset.paragraph === place.dataset.paragraph)
      .flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>(part)))
      .find((el) => el.dataset.path === held.dataset.path) : null);
    return () => {
      if (root.contains(held)) {
        // Moved into a new card, it is there without the focus.
        if (root.ownerDocument.activeElement === root.ownerDocument.body) held.focus({ preventScroll: true });
        return;
      }
      const now = new Map(this.notes().map((el) => [el.dataset.note, el]));
      const next = at < 0 ? undefined : [...order.slice(at), ...order.slice(0, at).reverse()].find((id) => now.has(id));
      const to = same() ?? now.get(next);
      (to ?? root).focus({ preventScroll: next === undefined });
    };
  }

  /** A group and its head with the button that folds it. `name` is remembered while it is folded. */
  private startGroup(name: string): { group: HTMLElement; head: HTMLElement } {
    const group = createDiv({ cls: 'wb-group' });
    group.dataset.paragraph = name;
    group.toggleClass('is-folded', this.folded.has(name));
    const head = group.createDiv({ cls: 'wb-group-head' });
    const fold = head.createEl('button', { cls: 'wb-fold clickable-icon', attr: { 'aria-label': 'Fold', 'aria-expanded': String(!this.folded.has(name)) } });
    setIcon(fold, 'chevron-down');
    fold.addEventListener('click', () => {
      const now = !this.folded.has(name);
      if (now) this.folded.add(name);
      else this.folded.delete(name);
      group.toggleClass('is-folded', now);
      fold.setAttr('aria-expanded', String(!now));
      this.renderRun();
      this.renderUndo();
    });
    return { group, head };
  }

  private drawWhole(reading: Whole, isChanged: boolean, isHere: boolean[]): HTMLElement {
    const { piece, at } = reading;
    const id = coachingKey(reading);
    const { group, head } = this.startGroup(id);
    group.addClass('is-whole');
    const words = head.createDiv({ cls: 'wb-group-words' });
    words.createDiv({ cls: 'wb-whole-title', text: 'What a reader took from each part' });
    const when = new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const skipped = describeSkipped(piece.skipped);
    words.createDiv({ cls: 'wb-group-meta', text: `${piece.words.toLocaleString('en')} words, read ${when}.${skipped ? ` Not read: ${skipped}.` : ''}${isChanged ? ' You changed the text since.' : ''}` });
    const x = head.createEl('button', { cls: 'wb-again clickable-icon', attr: { 'aria-label': 'Remove this reading' } });
    setIcon(x, 'x');
    x.addEventListener('click', () => this.host.dismissReading(id));

    const body = group.createDiv({ cls: 'wb-group-body' });
    body.createDiv({ cls: 'wb-parts-hint', text: 'In the model’s words, and some can be wrong. Is it what you meant to say there? Choose a line to go to its part.' });
    const change = changeIn(piece.parts);
    const list = body.createEl('ol', { cls: 'wb-parts' });
    for (const [i, p] of piece.parts.entries()) {
      const item = list.createEl('li');
      if (change?.part === i) item.createDiv({ cls: 'wb-change', text: change.key === 'tense' ? `From here in the ${change.after} tense. Up to here in the ${change.before} tense.` : `From here the narrator says “${change.after}”. Up to here “${change.before}”.` });
      const line = item.createEl('button', { cls: 'wb-part', text: p.says ?? `Not read: “${p.opening}…”`, attr: { title: isHere[i] ? `${p.opening}…` : 'You changed the first words of this part' } });
      line.toggleClass('is-unread', p.says === null);
      line.toggleClass('is-changed', !isHere[i]);
      line.disabled = !isHere[i];
      line.addEventListener('click', () => this.host.revealPart(reading, i));
    }
    return group;
  }

  private drawGroup(g: Group): Omit<Drawn, 'key'> {
    const para = g.coaching.paragraph;
    const { group, head } = this.startGroup(para);
    group.toggleClass('is-gone', g.from === null);
    const words = head.createDiv({ cls: 'wb-group-words' });
    const was = g.coaching.was ?? [];
    if (was.length) words.createDiv({ cls: 'wb-when', text: g.isChanged ? 'Last read' : 'Now' });
    // 0.1.0 kept no Sayback; the paragraph's opening says which one it is.
    if (g.coaching.sayback) words.createDiv({ cls: 'wb-sayback', text: g.coaching.sayback });
    else words.createDiv({ cls: 'wb-sayback is-opening', text: `${para.split(/\s+/).slice(0, 10).join(' ')}…` });
    const meta = words.createDiv({ cls: 'wb-group-meta' });
    if (g.from !== null) {
      const again = head.createEl('button', { cls: 'wb-again clickable-icon', attr: { 'aria-label': 'Coach this paragraph again' } });
      setIcon(again, 'refresh-cw');
      again.addEventListener('click', () => this.host.askAgain(para));
    }
    const status = groupStatus(g);
    const turn = (now: string | null) => {
      const its = this.host.turnOf(para, now);
      const text = its === 'now' ? 'The coach is at this paragraph now.' : its === 'next' ? 'Next in line.' : status;
      if (meta.getText() !== text) meta.setText(text);
    };

    if (was.length) this.drawBefore(words, g);

    const body = group.createDiv({ cls: 'wb-group-body' });
    const kinds: Drawn['kinds'] = [];
    const boxes: Argument[] = [];
    for (const { note: n, state, isOff, places } of g.notes) {
      const { card, kind } = this.drawNote(body, n, state, false, isOff, places);
      if (kind) kinds.push([n.family, kind]);
      const box = this.boxFor(n);
      box.moveTo(card);
      boxes.push(box);
    }
    this.drawAsides(body, g);
    return { el: group, kinds, boxes, turn };
  }

  /** The note went, and what the writer typed against it did not. */
  private drawWords(n: StoredNote): Omit<Drawn, 'key'> {
    const el = createDiv({ cls: 'wb-words', attr: { tabindex: '-1', role: 'group', 'aria-label': 'Your words about a note that is gone' } });
    const head = el.createDiv({ cls: 'wb-note-head' });
    head.createSpan({ cls: 'wb-note-quote', text: `“${n.quote}”`, attr: { title: n.quote } });
    const x = head.createEl('button', { cls: 'wb-dismiss clickable-icon', attr: { 'aria-label': 'Remove your words. You cannot undo this' } });
    setIcon(x, 'x');
    x.addEventListener('click', () => this.host.dropWords(rootOf(n.id)));
    el.createDiv({ cls: 'wb-note-diagnosis', text: 'This note is no longer in the list. What you wrote about it is kept here.' });
    const box = this.boxFor(n);
    box.moveTo(el);
    return { el, kinds: [], boxes: [box] };
  }

  private boxFor(note: StoredNote): Argument {
    const root = rootOf(note.id);
    const known = this.boxes.get(root);
    if (known) {
      known.note = note;
      return known.box;
    }
    // Another computer can have changed the note, so the newest is asked for each time.
    const now = () => this.boxes.get(root)?.note ?? note;
    const box = new Argument({
      state: () => this.host.argument(now()),
      type: (words) => this.host.typeWords(root, words),
      open: (isOpen) => this.host.openArgument(root, isOpen),
      send: () => this.host.argue(now().id),
      stop: () => this.host.stopArgument(root),
      remove: () => this.host.removeArgument(now().id),
    });
    this.boxes.set(root, { box, note });
    return box;
  }

  /** How many more things the reader noticed. What they are, when the writer asks: it is all here, and nothing is sent. */
  private drawAsides(parent: HTMLElement, { coaching, asides }: Group): void {
    const unshown = coaching.unshown ?? 0;
    const things = (n: number) => `${n} more ${n === 1 ? 'thing' : 'things'}`;
    const hidden = unshown ? `The reader noticed ${things(unshown)} that cannot be shown here.` : '';
    if (!asides.length) {
      if (hidden) parent.createDiv({ cls: 'wb-asides-hint', text: hidden });
      return;
    }
    const open = asides.filter((a) => a.state === 'open').length;
    const id = coachingKey(coaching);
    const button = parent.createEl('button', { cls: 'wb-asides-button' });
    setIcon(button.createSpan({ cls: 'wb-asides-icon' }), 'chevron-right');
    button.createSpan({ text: open ? `The reader noticed ${things(open)}` : `You rewrote the words of ${things(asides.length)}` });
    const list = parent.createDiv({ cls: 'wb-asides' });
    const draw = () => {
      const isOpen = this.asked.has(id);
      button.setAttr('aria-expanded', String(isOpen));
      list.empty();
      if (!isOpen) return;
      list.createDiv({ cls: 'wb-asides-hint', text: 'In the reader’s words, with no edit to try. These are wrong or trivial more often than notes are, so check them against your text.' });
      const mains = new Set(coaching.asides?.filter((a) => a.isMain).map((a) => a.id));
      for (const { note, state } of asides) this.drawNote(list, note, state, mains.has(note.id));
      if (hidden) list.createDiv({ cls: 'wb-asides-hint', text: hidden });
    };
    button.addEventListener('click', () => {
      if (!this.asked.delete(id)) this.asked.add(id);
      draw();
    });
    draw();
  }

  /** The older lines, under the new one. No word on which is better: the writer knows what was meant. */
  private drawBefore(parent: HTMLElement, { coaching, isChanged }: Group): void {
    const was = coaching.was ?? [];
    const before = parent.createDiv({ cls: 'wb-before' });
    const head = before.createDiv({ cls: 'wb-before-head' });
    head.createDiv({ cls: 'wb-when', text: isChanged ? 'Read before that' : 'Before the edit' });
    const x = head.createEl('button', { cls: 'wb-before-remove clickable-icon', attr: { 'aria-label': 'Remove what was read before the edit. You cannot undo this' } });
    setIcon(x, 'x');
    x.addEventListener('click', () => this.host.forgetBefore(coachingKey(coaching)));
    for (const l of was) {
      const line = before.createDiv({ cls: 'wb-before-line', text: l.says, attr: { title: `Read ${new Date(l.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` } });
      // Another reader, so not only the text is another one.
      if (l.by !== coaching.by) line.createDiv({ cls: 'wb-group-meta', text: `Read by another model: ${l.by ?? 'unknown'}` });
    }
  }

  private drawNote(parent: HTMLElement, n: StoredNote, state: NoteState, isMainAside = false, isOff = false, [first, ...others]: ShownPlace[] = []): { card: HTMLElement; kind: KindOfNote | null } {
    const card = parent.createDiv({ cls: `wb-note is-${state === 'open' ? 'open' : 'done'}`, attr: { tabindex: '0' } });
    card.dataset.note = n.id;
    card.toggleClass('is-off', isOff);
    card.addEventListener('focus', () => this.host.select(n.id));

    const head = card.createDiv({ cls: 'wb-note-head' });
    const { quote: words, why: says, nth } = first ?? { quote: n.quote, why: n.diagnosis, nth: 0 };
    const isHere = state === 'open';
    const quote = head.createEl(isHere ? 'a' : 'span', { cls: 'wb-note-quote', text: `“${words}”`, attr: { title: words } });
    if (isHere) quote.addEventListener('click', () => this.host.reveal(n, nth));
    const x = head.createEl('button', { cls: 'wb-dismiss clickable-icon', attr: { 'aria-label': isOff ? 'Remove this note' : state === 'open' ? 'Dismiss this note' : 'Clear this note' } });
    setIcon(x, 'x');
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      this.host.dismiss(n.id);
    });

    if (state !== 'open') {
      const done = card.createDiv({ cls: 'wb-note-done' });
      setIcon(done.createSpan({ cls: 'wb-note-done-icon' }), 'check');
      done.createSpan({ text: state === 'rewritten' ? 'Rewritten' : 'The paragraph is gone' });
      card.createDiv({ cls: 'wb-note-move', text: n.move || says });
      this.drawAlso(card, n, state, others);
      return { card, kind: null };
    }
    if (says) card.createDiv({ cls: 'wb-note-diagnosis', text: says });
    if (n.move) card.createDiv({ cls: 'wb-note-move', text: n.move });
    this.drawAlso(card, n, state, others);
    if (isMainAside) card.createDiv({ cls: 'wb-note-diagnosis', text: 'This is a main problem to the reader, but the model wrote no usable note on it.' });
    if (n.check) {
      const check = card.createEl('details', { cls: 'wb-note-check' });
      check.createEl('summary', { text: 'How to tell it worked' });
      check.createDiv({ text: n.check });
      check.open = this.openChecks.has(n.id);
      check.addEventListener('toggle', () => {
        if (check.open) this.openChecks.add(n.id);
        else this.openChecks.delete(n.id);
      });
    }
    const foot = card.createDiv({ cls: 'wb-note-foot' });
    const own = cardOfKind(n.family);
    foot.createSpan({ cls: `wb-level is-${n.level}`, text: own === null ? LEVEL_LABEL[n.level] : 'Your card' });
    const kind = new KindOfNote(card, foot, own ?? this.host.familyName(n.family), {
      open: (r, e) => this.host.openRewritten(r, e),
      isAsked: () => this.askedElsewhere.has(n.id),
      ask: (isAsked) => {
        if (isAsked) this.askedElsewhere.add(n.id);
        else this.askedElsewhere.delete(n.id);
      },
    });
    return { card, kind };
  }

  /** The other places that a card of the writer is about. What the model said of each stands at its mark in the text. */
  private drawAlso(card: HTMLElement, n: StoredNote, state: NoteState, others: ShownPlace[]): void {
    if (!others.length) return;
    card.createDiv({ cls: 'wb-note-also', text: 'Also at:' });
    for (const { quote, why, at, nth } of others) {
      const words = `“${quote}”`;
      if (!at) {
        card.createDiv({ cls: 'wb-note-place', text: state === 'open' ? `Rewritten: ${words}` : words });
        continue;
      }
      const place = card.createEl('button', { cls: 'wb-note-place', text: words, attr: why ? { title: why } : {} });
      place.dataset.path = String(nth);
      place.addEventListener('click', () => this.host.reveal(n, nth));
    }
  }

  private notes(): HTMLElement[] {
    return Array.from(this.listEl?.querySelectorAll<HTMLElement>('.wb-group:not(.is-folded) .wb-note') ?? []);
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as Node | null;
    const card = target?.instanceOf(HTMLElement) && target.hasClass('wb-note') ? target : null;
    if (!card) return;
    const all = this.notes();
    const i = all.indexOf(card);
    const id = card.dataset.note ?? '';
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      all[e.key === 'ArrowDown' ? Math.min(i + 1, all.length - 1) : Math.max(i - 1, 0)]?.focus();
    } else if (e.key === 'Enter') {
      const cur = this.host.current();
      const n = cur?.coachings.flatMap((c) => [...c.notes, ...asideNotes(c)]).find((x) => x.id === id);
      if (n && card.hasClass('is-open')) this.host.reveal(n);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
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
