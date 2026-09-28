// Marks each stored note's Quote in the editor. The notes are read from the
// plugin by file path; `workspace.updateOptions()` rebuilds every editor's
// marks when the store changes, and a doc change rebuilds this editor's.

import { editorInfoField } from 'obsidian';
import { Decoration, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';
import { anchor } from './store';
import type { StoredNote } from './store';

export function highlightExtension(notesOf: (path: string) => StoredNote[]) {
  const build = (view: EditorView): DecorationSet => {
    const file = view.state.field(editorInfoField).file;
    const notes = file ? notesOf(file.path) : [];
    if (!notes.length) return Decoration.none;
    const doc = view.state.doc.toString();
    const marks = notes.flatMap((n) => {
      const at = anchor(n, doc);
      return at ? [Decoration.mark({ class: 'wb-quote', attributes: { 'data-wb-note': n.id, title: n.diagnosis } }).range(at.from, at.to)] : [];
    });
    return Decoration.set(marks, true);
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = build(u.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}
