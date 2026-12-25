// Who may ask the model next.
//
// The server gets one request at a time from us. A long run (a whole note, a
// whole piece) takes minutes, and the writer goes on working in that time. So
// what the writer asks for goes between two requests of the run: after the
// answer that is under way, and before the next one of the run. What is asked
// for later waits for what was asked for earlier, to its end.
//
// No import from "obsidian".

import { Stopped } from './llm';

/** `work`, or `Stopped` as soon as the signal says so. */
function unless<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((done, fail) => {
    const stop = () => fail(new Stopped());
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    void work.then(done, fail).finally(() => signal.removeEventListener('abort', stop));
  });
}

export class Turns {
  /** What the writer asked for and is not over yet. */
  private asked = 0;
  /** Over when all of that is over. */
  private last: Promise<unknown> = Promise.resolve();
  /** The request of the run that is under way. */
  private underWay: Promise<unknown> = Promise.resolve();

  /** What the writer asked for just now. It begins when it is its turn, and holds the turn to its end. */
  async ask(work: () => Promise<void>, signal: AbortSignal): Promise<void> {
    this.asked++;
    const before = Promise.all([this.last, this.underWay]);
    let over = () => {};
    this.last = Promise.all([before, new Promise<void>((done) => { over = done; })]);
    try {
      await unless(signal, before);
      await work();
    } finally {
      this.asked--;
      over();
    }
  }

  /** One request of the run. */
  async run<T>(request: () => Promise<T>, signal: AbortSignal): Promise<T> {
    // While it waits, the writer can ask for more.
    while (this.asked) await unless(signal, this.last);
    if (signal.aborted) throw new Stopped();
    const answer = request();
    this.underWay = answer.catch(() => {});
    return answer;
  }
}
