// The text that a reading of the whole piece sends, for the person to read
// before it goes. It is made by the same function that makes the requests.

import { Modal } from 'obsidian';
import type { App } from 'obsidian';

/** What goes if the person presses now. */
export interface ToSend {
  /** The model and the address. */
  where: string;
  requests: string[];
  /** Why nothing goes; empty when it can. */
  no: string;
  /** Another one when other text would go. */
  mark: string;
}

export class SentText extends Modal {
  private mark = '';
  private isShown = false;

  /** `now` gives null when the note is gone. */
  constructor(app: App, private now: () => ToSend | null) {
    super(app);
  }

  override onOpen(): void {
    this.isShown = true;
    this.setTitle('The text that goes');
    this.look();
  }

  /** The note or the settings may have changed, here or on another device. */
  look(): void {
    if (!this.isShown) return;
    const now = this.now();
    const mark = now?.mark ?? 'gone';
    if (mark === this.mark) return;
    const isNew = this.mark !== '';
    this.mark = mark;
    this.contentEl.empty();
    if (isNew) this.contentEl.createEl('p', { cls: 'wb-sent-changed', text: 'This changed while you looked. What stands here now is the new text.', attr: { role: 'status' } });
    if (!now || now.no) return void this.contentEl.createEl('p', { text: now?.no ?? 'The note is not there any more. Nothing goes.' });
    const { length } = now.requests;
    this.contentEl.createEl('p', { text: `This goes to ${now.where} if you press Read the whole piece. It has not gone yet. If the model gives no usable answer, the same parts go again.` });
    this.contentEl.createEl('p', { text: 'The code and the labels in square brackets are drawn by lot each time.' });
    for (const [i, text] of now.requests.entries()) {
      this.contentEl.createEl('h4', { text: `Request ${i + 1} of ${length}` });
      this.contentEl.createDiv({ cls: 'wb-sent-text', text, attr: { tabindex: '0' } });
    }
  }

  override onClose(): void {
    this.isShown = false;
    this.contentEl.empty();
  }
}
