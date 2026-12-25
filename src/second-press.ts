// One press does one act.
//
// After a press the panel is drawn anew, and another button can come to lie
// under a mouse that did not move: × and then ↻, which sends the paragraph
// again, or Undo. The next press there was meant for what lay there before. So
// at one place a second press does the same kind of act, on the next note too,
// or none.

/** After this time the person has seen what lies under the mouse. */
const SEEN_MS = 2000;
/** A hand that holds still moves the mouse as far as this. */
const STILL_PX = 3;

/** Two buttons of one kind do the same to two notes. ↻ on two paragraphs is not one kind: each sends its own. */
function kindOf(at: Element): string {
  const { className, textContent } = at;
  if (at.closest('.wb-note')) return className;
  return [className, at.getAttribute('aria-label') ?? textContent, at.closest<HTMLElement>('.wb-group')?.dataset.paragraph].join('\n');
}

export function guardSecondPress(root: HTMLElement): void {
  let last: { kind: string | null; isGone: boolean; x: number; y: number; at: number } | null = null;
  const isThere = (e: MouseEvent) => last !== null && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= STILL_PX;
  const forget = () => { last = null; };
  root.addEventListener('pointermove', (e) => { if (!isThere(e)) forget(); });
  // The person moved the list, or went on with the keyboard.
  root.addEventListener('wheel', forget, { passive: true });
  root.addEventListener('keydown', forget);
  root.addEventListener('click', (e: MouseEvent & { pointerType?: string }) => {
    const target = e.target as Node | null;
    const at = target?.instanceOf(Element) ? target.closest('button, a') : null;
    const kind = at && kindOf(at);
    // After a × all below it moves up, so there a slower press counts as well. A finger does not rest between two touches.
    const isSlow = e.detail === 1 && e.pointerType === 'mouse' && last !== null && last.isGone && isThere(e) && Date.now() - last.at < SEEN_MS;
    const isSecond = e.detail > 1 || isSlow;
    if (isSecond && at && last?.kind !== kind) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    last = e.detail ? { kind, isGone: at?.matches('.wb-dismiss') ?? false, x: e.clientX, y: e.clientY, at: Date.now() } : null;
  }, { capture: true });
}
