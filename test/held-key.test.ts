import { expect, setSystemTime, test } from 'bun:test';
import { HeldKey } from '../src/held-key';
import { WritingBetterSettingTab } from '../src/settings';

interface El { isOurs: boolean; isField: boolean }
const card: El = { isOurs: true, isField: false };
const nextCard = { ...card };
const field: El = { isOurs: true, isField: true };
const note: El = { isOurs: false, isField: false };

/** A keyboard. `down` and `held` are true if the key got through. */
function keyboard() {
  const keys = new HeldKey((el) => (el as unknown as El).isOurs);
  const send = (repeat: boolean, key: string, on: El, mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) => {
    let passes = true;
    const target = { ...on, matches: () => on.isField };
    targets.set(on, targets.get(on) ?? target);
    keys.down({ key, code: key, repeat, ctrlKey: false, altKey: false, metaKey: false, ...mods, target: targets.get(on) as unknown as EventTarget, preventDefault() {}, stopImmediatePropagation: () => { passes = false; } });
    return passes;
  };
  const targets = new Map<El, object>();
  return { keys, down: send.bind(null, false), held: send.bind(null, true), up: (key: string) => keys.up({ key, code: key }) };
}

for (const key of ['Enter', ' ', 'Delete', 'Backspace', 'Tab']) {
  test(`“${key}” that went down in the panel does nothing in the note until it is let go`, () => {
    const k = keyboard();
    expect(k.down(key, card)).toBe(true);
    expect([k.held(key, note), k.held(key, note)]).toEqual([false, false]);
    k.up(key);
    expect([k.down(key, note), k.held(key, note)]).toEqual([true, true]);
  });
}

test('a held Delete does not go on to the next card, and arrows do', () => {
  const k = keyboard();
  k.down('Delete', card);
  expect(k.held('Delete', nextCard)).toBe(false);
  k.down('ArrowDown', card);
  expect([k.held('ArrowDown', nextCard), k.held('Tab', field)]).toEqual([true, true]);
});

test('another key at once after the act is typed, while the first is still down', () => {
  const k = keyboard();
  k.down('Enter', card);
  k.held('Enter', note);
  expect([k.down('a', note), k.held('a', note)]).toEqual([true, true]);
});

test('typing goes on in the field where it began, and not on a card after that', () => {
  const k = keyboard();
  k.down('Backspace', field);
  expect(k.held('Backspace', field)).toBe(true);
  expect(k.held('Backspace', card)).toBe(false);
  k.down('Enter', card);
  expect(k.held('Enter', field)).toBe(false);
});

test('Ctrl+Enter sends, so the Enter that stays down adds no line', () => {
  const k = keyboard();
  k.down('Enter', field, { ctrlKey: true });
  expect(k.held('Enter', field)).toBe(false);
  k.down('Backspace', field, { ctrlKey: true });
  expect(k.held('Backspace', field, { ctrlKey: true })).toBe(true);
});

test('what does not begin with the plugin is not touched', () => {
  const k = keyboard();
  for (const key of ['Enter', 'x', 'Backspace']) expect([k.down(key, note), k.held(key, note)]).toEqual([true, true]);
  k.down('Tab', card, { ctrlKey: true });
  expect(k.held('Tab', note, { ctrlKey: true })).toBe(true);
});

test('a command: Obsidian runs it before or after the plugin hears the key', async () => {
  const k = keyboard();
  k.keys.acts();
  k.down('j', note, { ctrlKey: true });
  expect([k.held('j', note, { ctrlKey: true }), k.held('j', note)]).toEqual([false, false]);
  k.up('j');
  await new Promise((done) => setTimeout(done, 2));
  expect([k.down('j', note), k.held('j', note)]).toEqual([true, true]);
  k.keys.acts();
  expect(k.held('j', note)).toBe(false);
});

test('a command that a mouse ran takes nothing from the next key', async () => {
  const k = keyboard();
  k.keys.acts();
  await new Promise((done) => setTimeout(done, 2));
  expect([k.down('Enter', note), k.held('Enter', note)]).toEqual([true, true]);
});

test('a repeat without its mark is known, and no key stays dead when nobody heard that it was let go', () => {
  try {
    const at = Date.UTC(2026, 11, 24);
    setSystemTime(at);
    const k = keyboard();
    k.down('Enter', card, { ctrlKey: true });
    setSystemTime(at + 500);
    expect(k.down('Enter', note)).toBe(false);
    setSystemTime(at + 1600);
    expect([k.down('Enter', note), k.held('Enter', note)]).toEqual([true, true]);
  } finally {
    setSystemTime();
  }
});

test('on a Mac, where a key under Cmd is not said to be let go, the next press is a new one', () => {
  const k = keyboard();
  k.down('Enter', card, { metaKey: true });
  expect(k.held('Enter', note)).toBe(false);
  expect(k.down('Enter', note)).toBe(true);
});

test('letting go of Ctrl first does not end the press', () => {
  const k = keyboard();
  k.down('Enter', card, { ctrlKey: true });
  k.up('Control');
  k.down('Control', note);
  expect(k.held('Enter', note)).toBe(false);
});

test('Enter held on “Forget all” is one press, so it does not answer its own question', () => {
  const acts: ((e: object) => void)[] = [];
  const button: any = { buttonEl: { addEventListener: (type: string, act: (e: object) => void) => { if (type === 'keydown') acts.push(act); } }, setButtonText: () => button, onClick: () => button };
  const tab = new WritingBetterSettingTab({} as never, { settings: {}, old: null } as never);
  Object.assign(tab, { host: { settings: {}, old: { bytes: 1, files: [], others: [] }, oldFolder: () => '' } });
  const rows = (tab.getSettingDefinitions() as { heading: string; items: { render?: (s: unknown) => void }[] }[]).filter((g) => g.heading !== 'Language model').flatMap((g) => g.items);
  for (const row of rows) row.render?.({ addButton: (f: (b: unknown) => void) => f(button) });
  expect(acts.length).toBe(2);
  for (const act of acts) {
    const pressed = (repeat: boolean) => {
      let isStopped = false;
      act({ key: 'Enter', repeat, preventDefault: () => { isStopped = true; } });
      return !isStopped;
    };
    expect([pressed(false), pressed(true)]).toEqual([true, false]);
  }
});
