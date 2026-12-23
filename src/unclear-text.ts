// Where text is left out because nobody can say what a mark hides, said to
// the writer: the line, the mark, and what to do about it.
//
// No import from "obsidian".

import type { Unclear } from './hidden';

const inWords = (n: number) => n.toLocaleString('en');
const place = ({ lines: [line], mark }: Unclear) => `on line ${inWords(line)} it is not clear ${mark ? `what “${mark}” hides` : 'what is hidden'}`;
const extent = ({ lines: [from, to], isToEnd }: Unclear) => (isToEnd ? 'nothing after it is read' : from === to ? 'the rest of that line is not read' : `the text up to line ${inWords(to)} is not read`);
const upper = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
const cure = (many: boolean) => (many ? 'Close these marks there, or take them out.' : 'Close the mark there, or take it out.');

/** The most places that are named one by one. */
const NAMED = 3;

/** For a reading of the whole piece; empty when there is no such place. */
export function unclearText(unclear: Unclear[]): string {
  if (!unclear.length) return '';
  const more = unclear.length - NAMED;
  const all = unclear.slice(0, NAMED).map((u) => `${upper(place(u))}, so ${extent(u)}.`);
  return [...all, more > 0 ? `So it is at ${inWords(more)} more ${more === 1 ? 'place' : 'places'}.` : '', cure(unclear.length > 1)].filter(Boolean).join(' ');
}

/** Why one paragraph was not coached. */
export const notSent = (by: Unclear | null): string =>
  by ? `This paragraph was not sent. ${upper(place(by))}, and this paragraph can be part of it. ${cure(false)}` : 'This paragraph is in a comment, so it was not sent.';

/** Which paragraphs of a note were not coached, and why, one entry for each. Empty when there is none. */
export function notCoached(why: (Unclear | 'comment' | 'short')[]): string {
  if (!why.length) return '';
  const by = new Map<Unclear, number>();
  for (const u of why) if (typeof u !== 'string') by.set(u, (by.get(u) ?? 0) + 1);
  const comments = why.filter((u) => u === 'comment').length;
  const short = why.filter((u) => u === 'short').length;
  const marks = [...by];
  const more = marks.slice(NAMED).reduce((sum, [, n]) => sum + n, 0);
  const paragraphs = (n: number) => `${inWords(n)} ${n === 1 ? 'paragraph' : 'paragraphs'}`;
  const all = marks.slice(0, NAMED).map(([u, n]) => `${paragraphs(n)}, because ${place(u)}`);
  if (more) all.push(`${paragraphs(more)} after other such marks`);
  if (comments) all.push(`${paragraphs(comments)} in a comment`);
  if (short) all.push(`${paragraphs(short)} too short without ${short === 1 ? 'its' : 'their'} comments`);
  return `Not coached: ${all.join('; ')}.${marks.length ? ` ${cure(marks.length > 1)}` : ''}`;
}
