// A notice covers a part of the window until it goes. The same sentence twice
// tells nothing new and covers more, such as the Undo button of the panel.

import { Notice } from 'obsidian';

const shown = new Map<string, Notice>();

/** Shows it, and takes an older one with the same words away. */
export function notify(text: string, ms?: number): void {
  shown.get(text)?.hide();
  shown.set(text, new Notice(text, ms));
}
