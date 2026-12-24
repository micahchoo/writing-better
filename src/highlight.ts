// The editor side: a mark on each open note's Quote, coloured by Level, a
// badge on each coached paragraph's first line, and a hover card with the
// Diagnosis and the Move. What is marked is `marks.ts#marksFor`.
//
// The marks rebuild on a doc change or on `refresh()`, never otherwise. Until
// 0.1.0 the store change went through `workspace.updateOptions()`, which does
// not rebuild a ViewPlugin that already exists: the marks of a new coaching
// appeared only after some later transaction, such as a click. `refresh()`
// dispatches an effect to every live editor instead.

import { editorInfoField } from 'obsidian';
import { StateEffect } from '@codemirror/state';
import type { Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, hoverTooltip } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { marksAt, marksFor } from './marks';
import type { Mark } from './marks';
import type { Coaching } from './store';

export interface HighlightHost {
  coachingsOf(path: string): Coaching[];
  /** The note was withdrawn, so its words are not marked. */
  isOff(id: string): boolean;
  /** The note selected in the panel, if any. */
  active(): string | null;
  /** A click on a marked Quote. */
  pick(path: string, id: string): void;
  /** The cursor moved in this file. */
  cursor(path: string, offset: number): void;
}

const refreshEffect = StateEffect.define<null>();

export function highlightExtension(host: HighlightHost): { extension: Extension; refresh: () => void } {
  const live = new Set<EditorView>();
  const pathOf = (view: EditorView) => view.state.field(editorInfoField, false)?.file?.path ?? null;

  class Marks {
    decorations: DecorationSet = Decoration.none;
    marks: Mark[] = [];
    constructor(readonly view: EditorView) {
      live.add(view);
      this.build();
    }
    build() {
      const path = pathOf(this.view);
      const coachings = path ? host.coachingsOf(path) : [];
      if (!coachings.length) {
        this.marks = [];
        this.decorations = Decoration.none;
        return;
      }
      const doc = this.view.state.doc;
      const { marks, badges } = marksFor(coachings, doc.toString(), host.active(), (id) => host.isOff(id));
      this.marks = marks;
      const ranges: Range<Decoration>[] = marks.map((m) => Decoration.mark({
        class: `wb-quote is-${m.level}${m.active ? ' is-active' : ''}`,
        attributes: { 'data-wb-note': m.id },
      }).range(m.from, m.to));
      for (const b of badges) {
        const line = doc.lineAt(b.from);
        ranges.push(Decoration.line({
          class: b.count ? 'wb-coached' : 'wb-coached is-quiet',
          attributes: { 'data-wb-count': b.count ? String(b.count) : '✓' },
        }).range(line.from));
      }
      this.decorations = Decoration.set(ranges, true);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(refreshEffect)))) this.build();
      const path = pathOf(u.view);
      if (u.selectionSet && path) host.cursor(path, u.state.selection.main.head);
    }
    destroy() {
      live.delete(this.view);
    }
  }

  const plugin = ViewPlugin.fromClass(Marks, {
    decorations: (v) => v.decorations,
    eventHandlers: {
      click(e) {
        const target = e.target as Node | null;
        const el = target?.instanceOf(HTMLElement) ? target.closest<HTMLElement>('.wb-quote') : null;
        const id = el?.dataset.wbNote;
        const path = pathOf(this.view);
        if (id && path) host.pick(path, id);
        return false;
      },
    },
  });

  const hover = hoverTooltip((view, pos) => {
    const found = marksAt(view.plugin(plugin)?.marks ?? [], pos);
    if (!found) return null;
    return {
      pos: found.from,
      end: found.to,
      above: true,
      create: () => {
        const dom = createDiv({ cls: 'wb-hover' });
        for (const m of found.marks) {
          const note = dom.createDiv({ cls: 'wb-hover-note' });
          if (m.diagnosis) note.createDiv({ cls: 'wb-hover-diagnosis', text: m.diagnosis });
          note.createDiv({ cls: 'wb-hover-move', text: m.move });
        }
        return { dom };
      },
    };
  }, { hoverTime: 250 });

  return {
    extension: [plugin, hover],
    refresh: () => {
      for (const view of live) view.dispatch({ effects: refreshEffect.of(null) });
    },
  };
}
