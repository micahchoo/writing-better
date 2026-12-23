// Invented notes from a seeded generator: the same seed gives the same text.
import type { Coaching, StoredNote } from '../../src/store';

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const COMMON = 'the of and a to in was that it he for on with as his they at be this from had not by but some what there we can out other were all your when up use how said an each she'.split(' ');
const STEMS = 'stone river lantern winter letter market bridge copper orchard signal ferry tunnel velvet harvest mirror thunder'.split(' ');
const ENDINGS = ['', 's', 'ed', 'ing', 'ly', 'en', 'ish', 'er'];
const pick = <T>(rand: () => number, from: T[]): T => from[Math.floor(rand() * from.length)] as T;

export function words(rand: () => number, n: number): string[] {
  return Array.from({ length: n }, () => (rand() < 0.45 ? pick(rand, COMMON) : pick(rand, STEMS) + pick(rand, ENDINGS) + (rand() < 0.3 ? String(Math.floor(rand() * 40)) : '')));
}

export const note = (id: string, quote: string, paragraph: string, level: StoredNote['level'] = 'line'): StoredNote => ({
  id, paragraph, quote, source: 'own', diagnosis: 'd', move: 'm', check: '', claim: 'c', family: 'presence', level, offered: [], at: 0,
});
export const coaching = (paragraph: string, notes: StoredNote[]): Coaching => ({ paragraph, sayback: 'It says a thing.', job: '', at: 0, notes });

/** `count` coached paragraphs with two notes each; every second one was edited after it was coached. */
export function longNote(count: number, seed = 7): { doc: string; coachings: Coaching[] } {
  const rand = random(seed);
  const coachings: Coaching[] = [];
  const now: string[] = [];
  for (let i = 0; i < count; i++) {
    const w = words(rand, 90);
    const was = `Item${i} ${w.join(' ')}.`;
    coachings.push(coaching(was, [note(`${i}-a`, w.slice(10, 15).join(' '), was, 'idea'), note(`${i}-b`, w.slice(50, 55).join(' '), was)]));
    if (i % 2) {
      const e = [...w];
      e.splice(50, 5, 'plain', 'new', 'words');
      e.splice(80, 2, 'here');
      now.push(`Item${i} ${e.join(' ')}.`);
    } else now.push(was);
  }
  return { doc: `${now.join('\n\n')}\n`, coachings };
}
