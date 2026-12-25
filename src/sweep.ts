// A run over many paragraphs that nobody has to watch.
//
// It takes minutes, and the note is not still in that time. So each paragraph
// is looked for when its turn comes, and read as it stands then. And one bad
// answer is no reason to leave the others unread: until 0.11.0 the run ended
// there. A paragraph that failed gets one more try after all the others. After
// a failure of the server the next request waits a little, for a server that
// starts anew needs some seconds. Many failures in a row end the run.
//
// No import from "obsidian".

import { BadReply, Changed, Stopped, TextChanged, isRefusal } from './llm';

/** Why a paragraph is left out, when its turn comes. The first three get another look at the end. */
export type Skip = 'typing' | 'opening' | 'gone' | 'fresh' | 'hidden';

export interface SweepPorts<T> {
  /** The paragraph as it stands now, or why it is not read. Null: the note was deleted. */
  find(was: string): Promise<T | Skip | null>;
  read(found: T): Promise<void>;
  /** Only what the writer types in is left. Waits a little before the next look. False when that took too long in all. */
  waitForWriter(): Promise<boolean>;
  /** After a failure of the server. */
  pause(ms: number, reason: Error): Promise<void>;
  /** Called when a paragraph is over: read, left out, or given up. */
  onOver?(over: number): void;
}

export interface Tally {
  read: number;
  skipped: Record<Skip, number>;
  /** Failed twice. */
  failed: number;
  reason: Error | null;
  isDeleted: boolean;
}

/** After the first failure in a row, the second and the third. With the next one the run ends. */
export const PAUSES = [2000, 5000, 15_000];
/** So often a paragraph is begun anew, when its text changes between two of its requests. */
const MOST_NEW = 3;

/** @param isPatient False for what the writer asked for just now: a failure is told at once. */
export async function sweep<T extends object>(all: string[], ports: SweepPorts<T>, tally: Tally, isPatient: boolean): Promise<void> {
  const line = all.map((was) => ({ was, hasFailed: false, isLate: false, isNew: 0 }));
  let inARow = 0;
  for (let item = line.shift(); item; item = line.shift()) {
    const found = await ports.find(item.was);
    if (found === null) {
      tally.isDeleted = true;
      return;
    }
    if (typeof found === 'string') {
      if ((found === 'typing' || found === 'opening' || found === 'gone') && !item.isLate) {
        item.isLate = true;
        line.push(item);
        continue;
      }
      // The others are done, so there is time to wait.
      if (found === 'typing' && await ports.waitForWriter()) {
        line.push(item);
        continue;
      }
      tally.skipped[found]++;
      ports.onOver?.(all.length - line.length);
      continue;
    }
    try {
      await ports.read(found);
      tally.read++;
      inARow = 0;
    } catch (e) {
      const reason = e instanceof Error ? e : new Error(String(e));
      if (reason instanceof TextChanged) {
        // What was asked about the old words is lost. No old words go for the rest of it.
        if (item.isNew++ < MOST_NEW) line.unshift(item);
        else tally.skipped.typing++;
        ports.onOver?.(all.length - line.length);
        continue;
      }
      if (!isPatient || reason instanceof Stopped || reason instanceof Changed || isRefusal(reason.message) || ++inARow > PAUSES.length) throw reason;
      if (item.hasFailed) {
        tally.failed++;
        tally.reason = reason;
      } else line.push({ ...item, hasFailed: true });
      // A server that answers needs no rest.
      if (line.length && !(reason instanceof BadReply)) await ports.pause(PAUSES[inARow - 1] ?? 0, reason);
    }
    ports.onOver?.(all.length - line.length);
  }
}

export const newTally = (): Tally => ({ read: 0, skipped: { typing: 0, opening: 0, gone: 0, fresh: 0, hidden: 0 }, failed: 0, reason: null, isDeleted: false });
