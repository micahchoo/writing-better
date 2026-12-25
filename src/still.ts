// The panel stands still under the pointer.
//
// While the coach reads, lines above the notes come and go and a group can
// come in above the one that the writer is at. A press then hits what came to
// lie under the pointer. So before each drawing the thing under the pointer is
// remembered, and after it the panel is scrolled until that thing is where it
// was. If there is nothing to scroll, room is made: below the list, or above
// it. The room goes when the pointer leaves the panel.

/** What the panel can name before and after a drawing. */
const NOTE = '.wb-note, .wb-words';
const GROUP = '.wb-group';
const HEAD = '.wb-head';

export class Still {
  private pointer: { x: number; y: number } | null = null;
  /** Where the thing under the pointer was meant to be. The browser rounds, and many small errors would add up. */
  private goal = NaN;
  private readonly stop = new AbortController();

  /** `above` stands before all that can change its height, `below` after it. Both are empty. */
  constructor(private readonly root: HTMLElement, private readonly above: HTMLElement, private readonly below: HTMLElement) {
    const { signal } = this.stop;
    // A finger is not there between two touches.
    const at = (e: PointerEvent) => {
      this.pointer = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
      // Two that hold the panel still would each correct the other.
      root.toggleClass('is-pointed-at', this.pointer !== null);
    };
    root.addEventListener('pointermove', at, { signal });
    root.addEventListener('pointerdown', at, { signal });
    root.addEventListener('pointerleave', () => {
      this.pointer = null;
      root.removeClass('is-pointed-at');
      this.letGo();
    }, { signal });
  }

  close(): void {
    this.stop.abort();
  }

  private readonly room = (el: HTMLElement, height: number) => el.setCssStyles({ height: height > 0 ? `${height}px` : '' });

  /** Takes the room away. After that nothing is held until the next drawing. */
  letGo(): void {
    this.goal = NaN;
    this.room(this.above, 0);
    this.room(this.below, 0);
  }

  /** Draws, and leaves what is under the pointer where it is. */
  keep(draw: () => void): void {
    const held = this.held().map((find) => ({ find, before: find()?.getBoundingClientRect().top }));
    draw();
    // Each is compared with its own place: when a note is gone, its group stays where the group was, not where the note was.
    const left = held.map(({ find, before }) => ({ before, now: find() })).find((x) => x.now && x.before !== undefined);
    if (!left?.now || left.before === undefined) return;
    const { now, before } = left;
    if (!(Math.abs(before - this.goal) < 1)) this.goal = before;
    const off = () => now.getBoundingClientRect().top - this.goal;
    const { root, above, below } = this;
    if (Math.abs(off()) < 0.5) return;
    // Room that was made before goes first.
    if (off() > 0 && above.offsetHeight) this.room(above, above.offsetHeight - off());
    root.scrollTop += off();
    // More than once: the first room takes the place of margins that met there before.
    for (let go = 0; go < 3; go++) {
      const low = off();
      if (Math.abs(low) < 1) return;
      if (low < 0) this.room(above, above.offsetHeight - low);
      else {
        // A list that is shorter than the panel must fill it first. Only what is more than that can be scrolled.
        const empty = Math.max(0, root.getBoundingClientRect().bottom - below.getBoundingClientRect().bottom);
        this.room(below, below.offsetHeight + empty + low);
        root.scrollTop += low;
      }
    }
  }

  /** How to find what is under the pointer again, also when it is drawn anew: the note first, then its group. */
  private held(): (() => HTMLElement | null)[] {
    const { root, pointer } = this;
    const el = pointer && root.ownerDocument.elementFromPoint(pointer.x, pointer.y);
    if (!el || el === root || !root.contains(el) || el.closest(HEAD)) return [];
    const note = el.closest<HTMLElement>(NOTE);
    const group = el.closest<HTMLElement>(GROUP);
    if (!note && !group) return [() => (root.contains(el) ? el as HTMLElement : null)];
    const id = note?.dataset.note;
    const name = group?.dataset.paragraph;
    const same = (all: string, is: (e: HTMLElement) => boolean) => Array.from(root.querySelectorAll<HTMLElement>(all)).find(is) ?? null;
    return [
      () => (note && root.contains(note) ? note : id === undefined ? null : same(NOTE, (e) => e.dataset.note === id)),
      () => (group && root.contains(group) ? group : name === undefined ? null : same(GROUP, (e) => e.dataset.paragraph === name)),
    ];
  }
}
