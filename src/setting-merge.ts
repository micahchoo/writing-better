// The settings of two computers. Each setting is dated by itself, and the
// later change of it wins: the model can come from one computer and the
// server address from another.
//
// They are written as earlier versions read them, one key to a setting. The
// dates stand beside them under `saved`. 0.3.0 hands on a key that it does not
// know, so each date also says which value it is of. A value that does not
// match was changed by 0.3.0, or by hand, after that date.
//
// No import from "obsidian".

import { UNDATED, hash, isGuessedFrom, isStamp, justAfter } from './merge';
import type { Clock, Held } from './merge';

export type Settings = Record<string, unknown>;
/** Each setting and when it was changed. */
export type Dated = Record<string, { value: unknown; v: string }>;

interface Beside extends Partial<Held> {
  changed: Record<string, [stamp: string, value: string]>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textOf = (value: unknown) => JSON.stringify(value) ?? '';
const nameOf = (value: unknown) => hash(textOf(value));

function dateOf(raw: Settings, key: string): { v: string; isOfThis: boolean } | null {
  const changed = isObject(raw.saved) && isObject(raw.saved.changed) ? raw.saved.changed[key] : undefined;
  if (!Array.isArray(changed) || !isStamp(changed[0])) return null;
  return { v: changed[0], isOfThis: changed[1] === nameOf(raw[key]) };
}

/** The key belongs in secret storage. If someone wrote it in a file, it goes no further. */
const keysOf = (raw: Settings) => Object.keys(raw).filter((k) => k !== 'saved' && k !== 'apiKey');

/** `ours` with what a file says of the settings. The same object if that is nothing new. */
export function joinSettings(ours: Dated, raw: Settings, clock: Clock): Dated {
  const next = { ...ours };
  let isNew = false;
  const dates = new Map(keysOf(raw).map((key) => [key, dateOf(raw, key)]));
  for (const date of dates.values()) if (date) clock.seeStamp(date.v);
  for (const [key, date] of dates) {
    const value = raw[key];
    // A key can be called `constructor`.
    const mine = Object.hasOwn(ours, key) ? ours[key] : undefined;
    const isSame = mine && textOf(mine.value) === textOf(value);
    let v: string | null = null;
    if (date?.isOfThis) {
      if (!mine || date.v > mine.v || (date.v === mine.v && textOf(value) > textOf(mine.value))) v = date.v;
    } else if (!mine) v = date ? justAfter(date.v) : UNDATED;
    // Changed without a date. If ours was changed since the date it had before, ours stands. 0.3.0 can change it twice on one date.
    else if (!isSame && (mine.v <= (date?.v ?? UNDATED) || isGuessedFrom(mine.v, date?.v ?? UNDATED))) v = justAfter(mine.v, date?.v ?? UNDATED);
    if (v === null) continue;
    next[key] = { value, v };
    isNew = true;
  }
  return isNew ? next : ours;
}

/** `ours` with what the person changed here. */
export function changeSettings(ours: Dated, changes: Settings, clock: Clock): Dated {
  const changed = keysOf(changes).filter((key) => !ours[key] || textOf(ours[key].value) !== textOf(changes[key]));
  if (!changed.length) return ours;
  const v = clock.tick();
  return { ...ours, ...Object.fromEntries(changed.map((key) => [key, { value: changes[key], v }])) };
}

export const plainSettings = (dated: Dated): Settings => Object.fromEntries(Object.entries(dated).map(([key, { value }]) => [key, value]));

/** As a file has them, with what is `held` in that file. */
export function writeSettings(dated: Dated, held?: Held): Settings {
  const saved: Beside = { ...held, changed: Object.fromEntries(Object.entries(dated).map(([key, { value, v }]) => [key, [v, nameOf(value)]])) };
  return { ...plainSettings(dated), saved };
}

/** What the file held when a version that knows of dates wrote it. */
export function heldBeside(raw: Settings): Held | undefined {
  const { at, has } = isObject(raw.saved) ? raw.saved : {};
  return isStamp(at) && typeof has === 'string' ? { at, has } : undefined;
}

/** True when the file lacks a setting or a date that we have. */
export const lacksSettings = (raw: Settings, dated: Dated): boolean =>
  Object.entries(dated).some(([key, { value, v }]) => textOf(raw[key]) !== textOf(value) || (v !== UNDATED && dateOf(raw, key)?.v !== v));
