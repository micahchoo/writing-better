// Where the writer argues with a note, at the foot of its card: a button, then
// a field for what the note gets wrong, then what came of it.
//
// The answer comes seconds later, when the writer can be typing here or aiming
// at the card below. So this box is made once for a note and moved into each
// new card, and while a request runs, and until the writer acts in the box
// again, it keeps the height it had. What a late result has more to say is
// scrolled to in the box.

import type { Objection } from './objection';

export interface ArgumentState {
  /** The words that are not answered yet. */
  draft: string;
  /** The field is open. */
  isOpen: boolean;
  isRunning: boolean;
  /** The words are in line, and did not go yet. */
  isWaiting: boolean;
  /** What became of the last try, if there was no answer. */
  says: string;
  /** What would be sent and to where, or why it cannot be. Empty while the field is closed. */
  line: string;
  objection: Objection | null;
  /** Says that the text is not what it was when the model answered; empty while it is. */
  changed: string;
  /** The words of the note are gone, or the note is. What was typed and what was answered stay, but nothing can be sent. */
  isDead: boolean;
}

export interface ArgumentHost {
  state(): ArgumentState;
  type(words: string): void;
  open(isOpen: boolean): void;
  send(): void;
  stop(): void;
  /** Take the exchange away. The words go back to the field. */
  remove(): void;
}

const DOUBLE_MS = 600;
const STILL_PX = 4;
const ASK = 'Say what the note gets wrong. The model reads the text again and answers. It can be wrong here too.';
const READS = 'The model reads the text again.';
const WAITS = 'Next in line, after the answer that the coach waits for now.';
const TITLE = { stands: 'The model keeps the note', withdrawn: 'The model took the note back', open: 'Not decided' };
const UNDECIDED = {
  nothing: 'The model doubts this note now, but found nothing in your words that it can check in the text. Say what the note gets wrong, or dismiss it.',
  wrong: 'The model doubts this note now, but it also did not find what you say in the text. So you decide.',
  right: '',
};

export class Argument {
  readonly el = createDiv({ cls: 'wb-argue' });
  private readonly ask: HTMLElement;
  private readonly form: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly field: HTMLTextAreaElement;
  private readonly line: HTMLElement;
  private readonly send: HTMLElement;
  private readonly close: HTMLElement;
  private readonly stop: HTMLElement;
  private readonly answer: HTMLElement;
  private readonly kept: HTMLElement;
  private drawn: Objection | null = null;
  private changed: HTMLElement | null = null;
  private more: HTMLElement | null = null;
  /** A held key may act only where it went down. */
  private isFresh = false;
  /** How far the field is scrolled. */
  private top = 0;
  private openedAt = 0;
  /** Where the mouse pressed Send, until it moves away. */
  private sentAt: { x: number; y: number } | null = null;

  constructor(private readonly host: ArgumentHost) {
    this.ask = this.button(this.el, 'I disagree', () => this.start(), 'wb-argue-ask');

    this.form = this.el.createDiv({ cls: 'wb-argue-form' });
    this.hint = this.form.createDiv({ cls: 'wb-argue-hint', attr: { role: 'status' } });
    this.field = this.form.createEl('textarea', { cls: 'wb-argue-field', attr: { rows: '4', 'aria-label': 'What the note gets wrong' } });
    this.field.addEventListener('input', () => {
      this.loosen();
      host.type(this.field.value);
    });
    this.field.addEventListener('scroll', () => { if (this.el.isConnected) this.top = this.field.scrollTop; });
    this.line = this.form.createDiv({ cls: 'wb-argue-line' });
    const row = this.form.createDiv({ cls: 'wb-argue-row' });
    this.send = this.button(row, 'Send', (e) => {
      if (e.detail) {
        this.sentAt = { x: e.clientX, y: e.clientY };
        const moved = (m: MouseEvent) => {
          if (this.isWhereSendWas(m)) return;
          this.sentAt = null;
          doc.removeEventListener('mousemove', moved);
        };
        const doc = this.el.ownerDocument;
        doc.addEventListener('mousemove', moved);
      }
      host.send();
    });
    this.close = this.button(row, 'Close', () => {
      host.open(false);
      this.ask.focus({ preventScroll: true });
    });
    this.stop = this.button(row, 'Stop', () => host.stop(), 'wb-argue-stop', true);

    this.answer = this.el.createDiv({ cls: 'wb-argue-answer', attr: { tabindex: '-1', role: 'group', 'aria-label': 'Answer to your words' } });
    this.kept = this.el.createDiv({ cls: 'wb-argue-kept' });

    this.el.addEventListener('keydown', (e) => {
      if (!e.repeat) this.isFresh = true;
      else if (!this.isFresh || (e.key === 'Enter' && e.target !== this.field)) e.preventDefault();
      if (e.key !== 'Escape' || e.target !== this.field || this.isOff(this.close)) return;
      e.preventDefault();
      e.stopPropagation();
      this.close.click();
    });
    // The second press of a double click on "I disagree" falls beside the field. On the card, the next Backspace would dismiss the note.
    this.el.addEventListener('mousedown', (e) => {
      if (e.detail > 1 && e.target !== this.field && Date.now() - this.openedAt < DOUBLE_MS) e.preventDefault();
    });
    this.el.addEventListener('focusin', () => { this.isFresh = false; });
  }

  private button(parent: HTMLElement, text: string, act: (e: MouseEvent) => void, cls = '', keepsHeight = false): HTMLElement {
    const b = parent.createEl('button', { cls, text });
    b.addEventListener('click', (e) => {
      // The second press of a double click is meant for what stood here before.
      if (e.detail > 1 || this.isOff(b)) return;
      if (e.detail && this.answer.contains(b) && this.isWhereSendWas(e)) return;
      if (!keepsHeight) this.loosen();
      act(e);
    });
    return b;
  }

  /** The buttons of the answer can come to lie where Send was, under a mouse that did not move. A press there was meant for Send. */
  private isWhereSendWas({ clientX, clientY }: MouseEvent): boolean {
    return this.sentAt !== null && Math.abs(clientX - this.sentAt.x) + Math.abs(clientY - this.sentAt.y) < STILL_PX;
  }

  private isOff = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true';
  /** Not `disabled`: that takes the focus away, and the keys with it. */
  private turn(b: HTMLElement, isOn: boolean): void {
    b.setAttr('aria-disabled', String(!isOn));
  }

  private start(): void {
    this.openedAt = Date.now();
    this.host.open(true);
    this.field.focus({ preventScroll: true });
    this.field.setSelectionRange(this.field.value.length, this.field.value.length);
    this.form.scrollIntoView({ block: 'nearest' });
  }

  private loosen(): void {
    this.el.removeClass('is-held');
    this.el.setCssStyles({ height: '' });
    this.hint.setCssStyles({ minHeight: '' });
  }

  hasFocus = (): boolean => this.el.contains(this.el.ownerDocument.activeElement);
  isField = (el: Element | null): boolean => el === this.field;
  /** The field is on the screen, so what happens to the request is said here. */
  get isInUse(): boolean {
    return this.el.isConnected && this.el.offsetHeight > 0 && !this.form.hasClass('is-hidden');
  }
  pressSend(): void {
    if (!this.isOff(this.send)) this.host.send();
  }

  /** Put it into this card. Nothing is measured here: the card is not on the page yet, and the list, shorter for that moment, would jump. `show` comes after. */
  moveTo(card: HTMLElement): void {
    card.appendChild(this.el);
  }

  show(): void {
    const { draft, isOpen, isRunning, isWaiting, says, line, objection, changed, isDead } = this.host.state();
    const had = this.hasFocus() ? this.el.ownerDocument.activeElement : null;
    if (isRunning && !this.el.hasClass('is-held') && this.isInUse) {
      this.hint.setCssStyles({ minHeight: `${this.hint.getBoundingClientRect().height}px` });
      this.el.setCssStyles({ height: `${this.el.getBoundingClientRect().height}px` });
      this.el.addClass('is-held');
    }
    const isForm = isOpen || isRunning;
    this.ask.toggleClass('is-hidden', isForm || isDead || objection !== null);
    this.form.toggleClass('is-hidden', !isForm);
    this.answer.toggleClass('is-hidden', isForm || objection === null);

    // After "Say more", the field begins with the words that were sent. They are not said twice.
    const kept = !isForm && draft.trim() && draft.trim() !== objection?.words ? `Your words, kept until Obsidian closes: ${draft}` : '';
    if (this.kept.getText() !== kept) this.kept.setText(kept);
    this.kept.toggleClass('is-hidden', !kept);

    const hint = isWaiting ? WAITS : isRunning ? READS : says || (isDead ? '' : ASK);
    if (this.hint.getText() !== hint) {
      this.hint.setText(hint);
      this.el.scrollTop = 0;
    }
    this.hint.toggleClass('is-trouble', !isRunning && says !== '');
    if (this.field.value !== draft) this.field.value = draft;
    this.field.readOnly = isRunning;
    if (this.line.getText() !== line) this.line.setText(line);
    this.turn(this.send, !isRunning && !isDead);
    this.turn(this.close, !isRunning);
    this.stop.toggleClass('is-off', !isRunning);
    this.turn(this.stop, isRunning);
    if (isForm && this.field.scrollTop !== this.top) this.field.scrollTop = this.top;
    this.drawAnswer(objection);
    if (this.changed?.getText() !== changed) this.changed?.setText(changed);
    this.changed?.toggleClass('is-hidden', !changed);
    this.more?.toggleClass('is-hidden', isDead);
    this.el.toggleClass('is-hidden', isDead && !isForm && !objection && !kept);

    // The focus stays in the box, but never on a button that a held key would press.
    if (!had || (had === this.stop ? isRunning : (had as HTMLElement).offsetParent !== null)) return;
    const next = isForm ? this.send : objection ? this.answer : this.ask;
    (next.offsetParent ? next : this.el.closest<HTMLElement>('[tabindex]'))?.focus({ preventScroll: true });
  }

  private drawAnswer(o: Objection | null): void {
    if (o === this.drawn) return;
    this.drawn = o;
    this.answer.empty();
    this.changed = null;
    this.more = null;
    if (!o) return;
    this.answer.createDiv({ cls: 'wb-argue-title', text: TITLE[o.verdict], attr: { role: 'status' } });
    if (o.quote) this.answer.createDiv({ cls: 'wb-argue-quote', text: `“${o.quote}”` });
    this.answer.createDiv({ cls: 'wb-argue-reason', text: o.verdict === 'open' ? UNDECIDED[o.writer] : o.reason });
    this.changed = this.answer.createDiv({ cls: 'wb-argue-hint' });
    this.answer.createDiv({ cls: 'wb-argue-words', text: `You said: ${o.words}` });
    const row = this.answer.createDiv({ cls: 'wb-argue-row' });
    this.more = this.button(row, 'Say more', () => this.start());
    const back = this.button(row, o.verdict === 'withdrawn' ? 'Put the note back' : 'Remove this answer', () => this.host.remove());
    back.setAttr('title', 'Your words go back to the field and are kept until Obsidian closes');
  }
}
