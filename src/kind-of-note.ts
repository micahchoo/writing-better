// The kind of a note, at the foot of its card. When the writer rewrote words
// for a note of that kind in other files, the kind is a button that shows where.
//
// The files are read after the card is drawn, so the answer comes when the
// writer can be aiming at something below it already. So the kind takes the
// same room with and without a place to go, and a list that is open is changed
// line by line: nothing that is open or has the focus is drawn again.

import type { Rewritten } from './traces';

export interface KindHost {
  open(r: Rewritten, event: MouseEvent): void;
  /** Did the writer ask for the list of this note? It stays so when the card is drawn again. */
  isAsked(): boolean;
  ask(isAsked: boolean): void;
}

interface Line {
  at: Rewritten;
  el: HTMLElement;
  words: HTMLElement;
}

/** Short, for a narrow panel cuts it off. */
const SAYS = 'See your rewrites';
const SAYS_MORE = 'You rewrote words for this kind of note in other files';

export class KindOfNote {
  private readonly slot: HTMLElement;
  private button: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private lines = new Map<string, Line>();
  private places: Rewritten[] = [];

  constructor(private readonly card: HTMLElement, private readonly foot: HTMLElement, private readonly name: string, private readonly host: KindHost) {
    this.slot = foot.createDiv({ cls: 'wb-kind' });
    this.slot.createSpan({ cls: 'wb-kind-name', text: name });
  }

  /** It says where, and not how often: that would be a claim about the writer. */
  show(places: Rewritten[]): void {
    if (places === this.places) return;
    this.places = places;
    if (places.length > 0 !== (this.button !== null)) this.change(places.length > 0);
    this.render();
  }

  private change(toButton: boolean): void {
    const hadFocus = this.button !== null && this.button === this.button.ownerDocument.activeElement;
    this.slot.empty();
    this.button = toButton ? this.slot.createEl('button', { cls: 'wb-elsewhere-button', attr: { title: SAYS_MORE } }) : null;
    (this.button ?? this.slot).createSpan({ cls: 'wb-kind-name', text: this.name });
    this.button?.createSpan({ cls: 'wb-kind-says', text: SAYS });
    this.button?.addEventListener('click', () => {
      this.host.ask(!this.host.isAsked());
      this.render();
    });
    if (hadFocus) this.card.focus({ preventScroll: true });
  }

  private render(): void {
    const isOpen = this.button !== null && this.host.isAsked();
    this.button?.setAttr('aria-expanded', String(isOpen));
    if (!isOpen) {
      if (this.list?.contains(this.list.ownerDocument.activeElement)) this.card.focus({ preventScroll: true });
      this.list?.remove();
      this.list = null;
      this.lines.clear();
      return;
    }
    if (!this.list) {
      // Right under its button, and before what else is on the card.
      this.list = createDiv({ cls: 'wb-elsewhere' });
      this.foot.after(this.list);
      this.list.createDiv({ cls: 'wb-asides-hint', text: 'Each line is how a paragraph starts now, in which you rewrote or cut words that a note of this kind was about. The model chose the kind and can be wrong. Some kinds come up for every writer.' });
    }
    for (const [path, { el }] of this.lines) {
      if (this.places.some((r) => r.path === path)) continue;
      if (el === el.ownerDocument.activeElement) this.button?.focus({ preventScroll: true });
      el.remove();
      this.lines.delete(path);
    }
    const held = this.list.ownerDocument.activeElement as HTMLElement | null;
    for (const [i, at] of this.places.entries()) {
      const line = this.lines.get(at.path) ?? this.add(this.list, at);
      line.at = at;
      if (line.words.getText() !== at.opening) line.words.setText(at.opening);
      // The hint is the first.
      if (this.list.children[i + 1] !== line.el) this.list.insertBefore(line.el, this.list.children[i + 1] ?? null);
    }
    // What is put in another place loses the focus.
    if (held && this.list.contains(held)) held.focus({ preventScroll: true });
  }

  private add(list: HTMLElement, at: Rewritten): Line {
    const el = list.createEl('button', { cls: 'wb-elsewhere-place' });
    el.createDiv({ cls: 'wb-elsewhere-name', text: at.path.slice(at.path.lastIndexOf('/') + 1).replace(/\.md$/, '') });
    el.dataset.path = at.path;
    const line = { at, el, words: el.createDiv({ cls: 'wb-elsewhere-words' }) };
    el.addEventListener('click', (e) => this.host.open(line.at, e));
    this.lines.set(at.path, line);
    return line;
  }
}
