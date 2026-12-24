// A key that is held down repeats. If its first press moved the focus from the
// panel into a note, the repeats went to the note and wrote over the words that
// the same press had selected (0.9.0 and 0.10.0).
//
// So one press acts once: until the key is let go, its repeats do nothing after
// an act of the plugin. Only two sorts of repeats go on: those that move
// through the panel (arrows, Tab), and typing in the field where the key went
// down. What did not begin with the plugin is not touched.

export interface KeyPress {
  key: string;
  code: string;
  repeat: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  target: EventTarget | null;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

interface Press {
  code: string;
  seenAt: number;
  /** A Mac does not tell when a key is let go under Cmd. */
  hasMeta: boolean;
  isOurs: boolean;
  /** The text field in which the key went down to type. */
  field: Element | null;
  hasActed: boolean;
}

/** What presses a control, or takes text away. */
const ACTS = new Set(['Enter', ' ', 'Delete', 'Backspace']);
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);
const FIELD = 'input, textarea, select';
/** Repeats come faster than this. After it a press is a new one, so no key stays dead if nobody heard that it was let go. */
const REPEAT_MS = 1000;

export class HeldKey {
  private press: Press | null = null;
  /** The act ran before `down` heard of its key: Obsidian hears a hotkey first. */
  private isActing = false;

  /** @param isOurs Is this element a part of the plugin's own screens? */
  constructor(private readonly isOurs: (el: Element) => boolean) {}

  /** The plugin acts now, from outside its own screens: a command or a line of a menu. */
  acts(): void {
    if (this.press) this.press.hasActed = true;
    this.isActing = true;
    window.setTimeout(() => { this.isActing = false; }, 0);
  }

  down(e: KeyPress): void {
    if (MODIFIERS.has(e.key)) return;
    const code = e.code || e.key;
    const target = e.target as Element | null;
    const isOurs = target !== null && 'matches' in target && this.isOurs(target);
    const known = this.press?.code === code ? this.press : null;
    // Letting go of Ctrl, or a change of the window, can take the mark of a repeat away.
    if (!e.repeat && !(known && !known.hasMeta && Date.now() - known.seenAt < REPEAT_MS)) {
      const isSend = e.key === 'Enter' && (e.ctrlKey || e.metaKey);
      this.press = { code, seenAt: Date.now(), hasMeta: e.metaKey, isOurs, field: isOurs && !isSend && target.matches(FIELD) ? target : null, hasActed: this.isActing };
      return;
    }
    if (known) known.seenAt = Date.now();
    if (!this.isSpent(e, known, isOurs)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  up({ key, code }: Pick<KeyPress, 'key' | 'code'>): void {
    if (this.press?.code === (code || key)) this.press = null;
  }

  private isSpent(e: KeyPress, press: Press | null, isOurs: boolean): boolean {
    if (press?.hasActed) return true;
    if (isOurs) return ACTS.has(e.key) && (press?.field ?? null) !== e.target;
    // A held Ctrl+Tab that left the panel is Obsidian's.
    return press !== null && press.isOurs && (ACTS.has(e.key) || !(e.ctrlKey || e.altKey || e.metaKey));
  }
}

/** For a button in the settings, which can be in a window that no plugin is told of: a held Enter presses it once. */
export function pressOnce(button: HTMLElement): void {
  button.addEventListener('keydown', (e) => { if (e.repeat && ACTS.has(e.key)) e.preventDefault(); });
}
