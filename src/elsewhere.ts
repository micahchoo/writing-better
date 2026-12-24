// What `traces.ts` finds in other notes, kept ready for the panel. The panel
// asks at each key, and only looks at what is known already. Files are read
// when the note, its Families, the store or a file changed, one look at a
// time, and with pauses, so that a key never waits for it.
//
// No import from "obsidian".

import type { Paragraph } from './paragraphs';
import { placesOf } from './store';
import type { NoteStore } from './store';
import { LEAST, Looked, evidenceIn, rewrittenElsewhere } from './traces';
import type { Rewritten } from './traces';

export interface ElsewhereHost {
  store(): NoteStore;
  /** The file as it is on the disk; null when there is none. */
  read(path: string): Promise<string | null>;
  onFound(): void;
  now?: () => number;
}

/** After a change, more changes can follow at once. */
const PAUSE_MS = 300;
/** Work this long, then let the keys come through. */
const SLICE_MS = 8;
/** So many texts are kept, split into paragraphs. */
const TEXTS = 60;

const NONE: Rewritten[] = [];
const pause = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));

export class Elsewhere {
  private found = new Map<string, Rewritten[]>();
  /** For which note `found` is. */
  private path: string | null = null;
  private wanted: { path: string; text: string; families: string[] } | null = null;
  /** Names what the last look looked for, and in which store. */
  private seen: { key: string; outcomes: unknown; byPath: unknown; gone: unknown } | null = null;
  private isLooking = false;
  private isClosed = false;
  private texts = new Map<string, Looked>();

  constructor(private readonly host: ElsewhereHost) {}

  /** For the note in the panel. What an earlier look found is there at once; the rest comes with `onFound`. */
  want(path: string, text: string, families: Iterable<string>): void {
    if (path !== this.path) this.found = new Map();
    this.path = path;
    this.wanted = { path, text, families: [...new Set(families)].sort() };
    if (!this.isLooking && !this.isKnown()) void this.look();
  }

  of(family: string): Rewritten[] {
    return this.found.get(family) ?? NONE;
  }

  /** A file changed, came or went. */
  changed(): void {
    this.seen = null;
    if (this.wanted && !this.isLooking) void this.look();
  }

  /** Show nothing until the next look. */
  clear(): void {
    this.found = new Map();
    this.texts.clear();
    this.changed();
  }

  close(): void {
    this.isClosed = true;
  }

  private keyOf(): string {
    return JSON.stringify([this.wanted?.path, this.wanted?.families]);
  }

  private isKnown(): boolean {
    const { outcomes, byPath, gone } = this.host.store();
    const { seen } = this;
    return seen !== null && seen.key === this.keyOf() && seen.outcomes === outcomes && seen.byPath === byPath && seen.gone === gone;
  }

  private async look(): Promise<void> {
    this.isLooking = true;
    try {
      while (!this.isClosed && this.wanted && !this.isKnown()) {
        await pause(PAUSE_MS);
        const { path, text, families } = this.wanted;
        const store = this.host.store();
        this.seen = { key: this.keyOf(), outcomes: store.outcomes, byPath: store.byPath, gone: store.gone };
        const all = evidenceIn(store);
        const next = new Map<string, Rewritten[]>();
        const current = { path, look: new Looked(text) };
        const files = new Map<string, Promise<Looked | null>>();
        let since = performance.now();
        const read = (p: string) => {
          let file = files.get(p);
          if (!file) files.set(p, file = this.lookAt(p));
          return file;
        };
        const whereIs = (e: { path: string; after: string | undefined }) => placesOf(store, e);
        for (const family of families) {
          if (new Set(all.get(family)?.map((e) => e.path)).size < LEAST) continue;
          next.set(family, await rewrittenElsewhere(store, family, current, whereIs, async (p) => {
            if (performance.now() - since > SLICE_MS) {
              await pause(0);
              since = performance.now();
            }
            return read(p);
          }, (this.host.now ?? Date.now)()));
        }
        // The writer can have gone to another note, or have had all forgotten.
        if (this.wanted.path !== path || this.host.store().gone !== store.gone) continue;
        const said = (m: Map<string, Rewritten[]>) => JSON.stringify([...m].filter(([, l]) => l.length).map(([f, l]) => [f, l.map((r) => [r.path, r.opening])]));
        const isNew = said(next) !== said(this.found);
        this.found = next;
        if (isNew && !this.isClosed) this.host.onFound();
      }
    } finally {
      this.isLooking = false;
    }
  }

  private async lookAt(path: string): Promise<Looked | null> {
    const text = await this.host.read(path);
    const was = this.texts.get(path);
    this.texts.delete(path);
    if (text === null) return null;
    const look = was?.text === text ? was : new Looked(text);
    this.texts.set(path, look);
    const [oldest] = this.texts.keys();
    if (this.texts.size > TEXTS && oldest !== undefined) this.texts.delete(oldest);
    return look;
  }
}

/** Where it stands in this text now. */
export const placeIn = (r: Rewritten, text: string): Paragraph | null => {
  const look = new Looked(text);
  const p = r.evidence.find(look);
  return p && look.shown(p) ? p : null;
};
