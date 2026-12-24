// What a reader took before the edit: which earlier line belongs to a paragraph, and which does not.
import { describe, expect, test } from 'bun:test';
import { withBefore } from '../src/before';
import { currentParagraph, wholeParagraph, wordsOf } from '../src/locate';
import { groupStatus, groupsFor } from '../src/marks';
import { coachingsFor, emptyStore, forgetBefore, loadStore, putCoaching, readStore, redoReplacement, renamePath, undoRemoval } from '../src/store';
import type { NoteStore } from '../src/store';
import { merge } from '../src/merge';

const A = 'The ferry left at six and my father stood on the pier with his hat in both hands until we lost him.';
const B = 'My aunt kept the shop open all that winter although nobody came in except to ask about the price of coal.';
const C = 'In spring the letters stopped, and the postman crossed the road before he reached our gate.';
const EDITED = B.replace('although nobody came in', 'for the two men who still came');
const note = (...ps: string[]) => ps.join('\n\n');
let now = 0;
/** Coaches one paragraph as the plugin does. */
function coach(s: NoteStore, doc: string, paragraph: string, says: string, by = 'm', path = 'a.md'): NoteStore {
  const at = ++now;
  return putCoaching(s, path, doc, withBefore(s, path, doc, { id: `c${at}`, paragraph, sayback: says, job: '', at, notes: [], by, asides: [] }), at);
}
const seen = (s: NoteStore, path = 'a.md') => coachingsFor(s, path).map((c) => [c.sayback, ...(c.was ?? []).map((l) => l.says)]);

describe('the line from before the edit', () => {
  test('stands under the new one after an edit, and after a restart', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    s = coach(loadStore(JSON.parse(JSON.stringify(s))), note(A, EDITED, C), EDITED, 'two', 'other');
    expect(seen(s)).toEqual([['two', 'one']]);
    expect(coachingsFor(s, 'a.md')[0]?.was?.[0]).toMatchObject({ says: 'one', by: 'm' });
    expect(seen(loadStore(JSON.parse(JSON.stringify(s))))).toEqual([['two', 'one']]);
  });
  test('the old words of the writer are not kept with it', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    s = coach(s, note(A, EDITED, C), EDITED, 'two');
    expect(JSON.stringify(s.byPath)).not.toContain('although nobody came in');
  });
  test('the same text read again: the line stays that of before the last edit, and none is made up', () => {
    let s = coach(coach(emptyStore(), note(A, B), B, 'one'), note(A, B), B, 'two');
    expect(seen(s)).toEqual([['two']]);
    s = coach(s, note(A, EDITED), EDITED, 'three');
    s = coach(s, note(A, EDITED), EDITED, 'four');
    expect(seen(s)).toEqual([['four', 'two']]);
  });
  test('only a comment was changed: a reader got the same text', () => {
    const s = coach(emptyStore(), note(A, B), B, 'one');
    const noted = `${B} %%look at the date%%`;
    expect(seen(coach(s, note(A, noted), noted, 'two'))).toEqual([['two']]);
  });
  test('a sentence added at the end or in front is an edit of the same paragraph', () => {
    for (const next of [`${B} She never told us why.`, `It was a hard year. ${B}`]) {
      const s = coach(emptyStore(), note(A, B, C), B, 'one');
      expect(wholeParagraph(note(A, next, C), B)?.text).toBe(next);
      expect(seen(coach(s, note(A, next, C), next, 'two'))).toEqual([['two', 'one']]);
    }
  });
  test('a small edit in scripts with marks, and in scripts without spaces', () => {
    for (const [was, next] of [
      ['सुबह की पहली बस अभी नहीं आई थी। माँ ने रसोई में चाय का पानी चढ़ाया।', 'सुबह की दूसरी बस अभी नहीं आई थी। माँ ने रसोई में चाय का पानी चढ़ाया।'],
      ['रात्री पाऊस पडला आणि सकाळी अंगणात पाणी साचले होते. आई दारात उभी राहून बघत होती.', 'रात्री पाऊस पडला आणि सकाळी रस्त्यावर पाणी साचले होते. आई दारात उभी राहून बघत होती.'],
      ['妈妈在厨房里烧水泡茶，爷爷拿着报纸坐在门口，巷子拐角睡着一条黄狗。', '妈妈在厨房里烧水泡茶，爷爷拿着报纸坐在门口，巷子拐角睡着一条黑狗。'],
      ['私は昨日の朝早く駅まで歩いて行って古い友達に会いました。', '私は昨日の朝早く駅まで走って行って古い友達に会いました。'],
      ['แม่ต้มน้ำชงชาอยู่ในครัวตั้งแต่เช้ามืดแล้วเรียกทุกคนมากินข้าว', 'แม่ต้มน้ำชงชาอยู่ในครัวตั้งแต่เช้ามืดแล้วเรียกน้องมากินข้าว'],
    ] as const) {
      const s = coach(emptyStore(), note(A, was, C), was, 'one');
      expect(seen(coach(s, note(A, next, C), next, 'two'))).toEqual([['two', 'one']]);
    }
  });
  test('two paragraphs became one: both lines', () => {
    const doc = note(A, B, C);
    const s = coach(coach(emptyStore(), doc, A, 'one'), doc, B, 'two');
    expect(seen(coach(s, note(`${A} ${B}`, C), `${A} ${B}`, 'three'))).toEqual([['three', 'one', 'two']]);
  });
  test('moved and edited, renamed, on another computer', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    s = renamePath(s, 'a.md', 'b.md');
    s = coach(s, note(EDITED, A, C), EDITED, 'two', 'm', 'b.md');
    expect(seen(merge(emptyStore(), s), 'b.md')).toEqual([['two', 'one']]);
  });
  test('taken back and taken again: each reading has its own', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    const doc = note(A, EDITED, C);
    s = undoRemoval(coach(s, doc, EDITED, 'two'), 'a.md', doc, ++now);
    expect(seen(s)).toEqual([['one']]);
    expect(seen(redoReplacement(s, 'a.md', doc, ++now))).toEqual([['two', 'one']]);
  });
});

describe('no line where it could be another paragraph\'s', () => {
  const like = 'My aunt kept a dog in the shop that winter, although nobody liked the dog and it did not like us.';
  test('the paragraph was deleted, and one like it was there all the time', () => {
    const s = coach(emptyStore(), note(A, B, like, C), B, 'one');
    expect(seen(coach(s, note(A, like, C), like, 'two')).flat()).not.toContain('one');
    const edited = like.replace('did not like us', 'bit my father');
    expect(seen(coach(s, note(A, edited, C), edited, 'two'))).toContainEqual(['two']);
  });
  test('a list of lines that are nearly the same', () => {
    const day = (d: string) => `On ${d} we walked to the harbour in the morning and counted the boats that had come in.`;
    const s = coach(emptyStore(), note(day('Monday'), day('Tuesday'), day('Friday')), day('Monday'), 'one');
    expect(seen(coach(s, note(day('Tuesday'), day('Friday')), day('Tuesday'), 'two'))).toContainEqual(['two']);
    const sunday = day('Tuesday').replace('boats', 'ships');
    expect(seen(coach(s, note(sunday, day('Friday')), sunday, 'two'))).toContainEqual(['two']);
  });
  test('two that are the same, and one of them edited', () => {
    const s = coach(emptyStore(), note(B, A, B), B, 'one');
    expect(seen(coach(s, note(EDITED, A, B), EDITED, 'two'))).toEqual([['one'], ['two']]);
  });
  test('a word that stands in another paragraph too', () => {
    const s = coach(emptyStore(), note('Yes', A), 'Yes', 'one');
    const doc = note(`Yesterday ${A}`);
    expect(seen(coach(s, doc, `Yesterday ${A}`, 'two'))).toEqual([['one'], ['two']]);
  });
  test('it still stands there, and its words are also in a longer paragraph', () => {
    const doc = note(`${B} She never told us why.`, A, B);
    expect(wholeParagraph(doc, B)).toEqual({ text: B, from: doc.lastIndexOf(B) });
  });
  test('the older reading had no line', () => {
    const s = coach(emptyStore(), note(A, B, C), B, ' ');
    expect(seen(coach(s, note(A, EDITED, C), EDITED, 'two'))).toEqual([['two']]);
  });
  test('0.6.0 did not write down if there was one like it', () => {
    const s = coach(emptyStore(), note(A, B, C), B, 'one');
    const old = loadStore({ ...s, byPath: { 'a.md': s.byPath['a.md']?.map(({ isAlone: _a, by: _y, ...c }) => c) } });
    expect(seen(coach(old, note(A, EDITED, C), EDITED, 'two'))).toEqual([['two']]);
  });
  test('another one was written over it: the place proves nothing', () => {
    const nell = `"The club's still going," she said. "They go to Blackpool. I'll see they get it. I'll tell them who it's from."`;
    const he = `He said that she needn't tell them that. "It'll go on the ticket," said Nell.`;
    const hindi = ['मुझे नींद नहीं आ रही थी। उसमें पाँच सौ रुपये और एक तस्वीर थी। मैंने घड़ी देखी और इंतज़ार किया।', 'कहानी में एक राजा और एक चिड़िया थी। स्टेशन लगभग खाली था। गाड़ी चालीस मिनट देर से आई।'] as const;
    const days = ['Today I went to the lake with my sister and we saw two herons on the way back.', 'Today I went to the clinic with my brother and we saw a broken umbrella on the way back.'] as const;
    for (const [was, next] of [[nell, he], hindi, days]) {
      expect(seen(coach(coach(emptyStore(), was, was, 'one'), next, next, 'two')).every((c) => c.length === 1)).toBe(true);
      expect(seen(coach(coach(emptyStore(), note(A, was, C), was, 'one'), note(A, next, C), next, 'two')).every((c) => c.length === 1)).toBe(true);
    }
    const br = '* * *';
    const s = coach(emptyStore(), note(br, nell, br, he, br), nell, 'one');
    expect(seen(coach(s, note(br, he, br), he, 'two')).every((c) => c.length === 1)).toBe(true);
  });
  test('eight words in a row are left, or seven', () => {
    const row = 'the postman crossed the road before he reached';
    const lines = (was: string, next: string) => seen(coach(coach(emptyStore(), was, was, 'one'), next, next, 'two')).at(-1);
    expect(lines(`Then ${row} our gate.`, `Once ${row} a wall.`)).toEqual(['two', 'one']);
    expect(lines(`Then ${row} our gate.`, `Once ${row.replace('reached', 'saw')} our gate.`)).toEqual(['two']);
  });
  test('thirteen Chinese letters in a row, or twelve', () => {
    const row = '巷子拐角睡着一条黄狗和两只';
    const lines = (was: string, next: string) => seen(coach(coach(emptyStore(), was, was, 'one'), next, next, 'two')).at(-1);
    expect(lines(`看${row}猫`, `听${row}鸟`)).toEqual(['two', 'one']);
    expect(lines(`看${row}猫`, `听${row.slice(1)}鸟`)).toEqual(['two']);
  });
  test('33 Thai letters in a row, or 32', () => {
    const row = Array.from('แม่ต้มน้ำชงชาอยู่ในครัวตั้งแต่เช้ามืดแล้ว').slice(0, 33).join('');
    const lines = (was: string, next: string) => seen(coach(coach(emptyStore(), was, was, 'one'), next, next, 'two')).at(-1);
    expect(lines(`ก${row}ข`, `ค${row}ง`)).toEqual(['two', 'one']);
    expect(lines(`ก${row}ข`, `ค${row.slice(1)}ง`)).toEqual(['two']);
  });
  test('one of its sentences went into another paragraph, and the rest is gone', () => {
    const kept = 'We ate at the long table by the window that evening.';
    const was = `${kept} Outside a dog barked, then another; somebody shouted, a door slammed, glass broke, and afterwards nothing moved.`;
    const next = `${kept} Father cut bread, Ilse poured soup, uncle Matti counted coins, candles smoked, plates clattered, everybody talked about ships.`;
    expect(seen(coach(coach(emptyStore(), was, was, 'one'), next, next, 'two')).at(-1)).toEqual(['two']);
  });
  test('paragraphs after one pattern: then in the note, or now', () => {
    const day = (who: string, what: string) => `We went out with ${who} and saw ${what} on the way back to the house. Slept well and ate bread at the window.`;
    const other = 'And in June we talked of ships on the way back to the shore.';
    const [was, next] = [day('Anna', 'a tram'), day('Imre', 'two herons')];
    expect(seen(coach(coach(emptyStore(), note(was, other), was, 'one'), next, next, 'two')).at(-1)).toEqual(['two']);
    expect(seen(coach(coach(emptyStore(), was, was, 'one'), note(next, other), next, 'two')).at(-1)).toEqual(['two']);
  });
  test('the writer hid in a comment what the older line was about', () => {
    const s = coach(emptyStore(), note(A, B, C), B, 'one');
    const hid = B.replace('although nobody came in', '%%although nobody came in%%');
    expect(seen(coach(s, note(A, hid, C), hid, 'two'))).toEqual([['two']]);
  });
  test('a comment is new or changed: no line, whatever else is in it, and none is handed on', () => {
    const secret = 'Anna is expecting a child in May.';
    const s = coach(emptyStore(), note(A, `${B} ${secret}`, C), `${B} ${secret}`, 'one');
    for (const hid of [`${B} %%cut this for now, too private, perhaps in a later draft: ${secret}%%`, `${B} <!-- the child -->`, `${B} %%\n${secret}\n%%`]) {
      expect(seen(coach(s, note(A, hid, C), hid, 'two'))).toEqual([['two']]);
      const cut = coach(s, note(A, B, C), B, 'two');
      expect(seen(cut)).toEqual([['two', 'one']]);
      expect(seen(coach(cut, note(A, hid, C), hid, 'three'))).toEqual([['three']]);
    }
  });
  test('a comment that began above the paragraph ends in it', () => {
    const secret = 'Anna is expecting a child in May.';
    const s = coach(emptyStore(), note(A, `${secret} ${B}`, C), `${secret} ${B}`, 'one');
    const hid = `${secret} --> ${B}`;
    expect(seen(coach(s, note(A, '<!-- cut this', hid, C), hid, 'two')).at(-1)).toEqual(['two']);
  });
  test('the comment was there at the older reading: the line stands', () => {
    const [was, next] = [`${B} %%look at the date%%`, `${EDITED} %%look at the date%%`];
    const s = coach(emptyStore(), note(A, was, C), was, 'one');
    expect(seen(coach(s, note(A, next, C), next, 'two'))).toEqual([['two', 'one']]);
  });
});

describe('the store', () => {
  test('keeps three lines at most, and a long one is cut', () => {
    let s = emptyStore();
    const parts = [A, B, C, 'Nobody in our street said a word about any of this until the summer came again.'];
    for (const p of parts) s = coach(s, note(...parts), p, `${p} `.repeat(40));
    const all = parts.join(' ');
    const [one] = coachingsFor(coach(s, all, all, 'new'), 'a.md');
    expect(one?.was).toHaveLength(3);
    expect(Math.max(...(one?.was ?? []).map((l) => l.says.length))).toBeLessThanOrEqual(1000);
  });
  test('a damaged list of lines: the reading stays, and the damage is told', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    s = coach(s, note(A, EDITED, C), EDITED, 'two');
    for (const was of ['x', [{ says: 3, key: 'k', at: 1 }], [null]]) {
      const read = readStore({ ...s, byPath: { 'a.md': s.byPath['a.md']?.map((c) => ({ ...c, was })) } });
      expect([read.damaged, seen(read.store)]).toEqual([true, [['two']]]);
    }
  });
  test('the writer takes the older line away: also from what an undo would bring back', () => {
    let s = coach(emptyStore(), note(A, B, C), B, 'one');
    const doc = note(A, EDITED, C);
    s = coach(s, doc, EDITED, 'two');
    s = coach(s, doc, EDITED, 'three');
    s = forgetBefore(s, 'a.md', 'c' + now);
    expect(seen(s)).toEqual([['three']]);
    expect(seen(undoRemoval(s, 'a.md', doc, ++now))).toEqual([['two']]);
  });
  test('a line that was taken away does not come back when the older reading does', () => {
    const doc = note(A, EDITED, C);
    let s = coach(coach(emptyStore(), note(A, B, C), B, 'one'), doc, EDITED, 'two');
    s = forgetBefore(s, 'a.md', 'c' + now);
    s = loadStore(JSON.parse(JSON.stringify(undoRemoval(s, 'a.md', doc, ++now))));
    expect(seen(s)).toEqual([['one']]);
    expect(seen(coach(s, doc, EDITED, 'three'))).toEqual([['three']]);
  });
});

describe('the panel', () => {
  const status = (s: NoteStore, doc: string) => groupsFor(coachingsFor(s, 'a.md'), doc).map(groupStatus);
  test('a line about a text that was changed says so, and does not say that the new text reads well', () => {
    const s = coach(emptyStore(), note(A, B, C), B, 'one');
    expect(status(s, note(A, B, C))).toEqual(['Reads well. Nothing to note.']);
    expect(status(s, note(A, EDITED, C))).toEqual(['Read before the text changed.']);
    expect(status(s, note(A, `${B} More.`, C))).toEqual(['Read before the text changed.']);
    expect(status(s, note(A, C, B))).toEqual(['Reads well. Nothing to note.']);
  });
});

describe('words', () => {
  test('a vowel sign is a part of its word', () => {
    expect(wordsOf('पहली बस, मराठी; പെയ്തു ತೆರೆದರು المَدرَسَةِ cafe\u0301')).toEqual(['पहली', 'बस', 'मराठी', 'പെയ്തു', 'ತೆರೆದರು', 'المَدرَسَةِ', 'cafe\u0301']);
    expect(wordsOf('می\u200Cروم ക്\u200Dഷ')).toEqual(['می\u200Cروم', 'ക്\u200Dഷ']);
  });
  test('without spaces, pairs of letters stand for words', () => {
    expect(wordsOf('ラーメン、2 bowls 好')).toEqual(['ラー', 'ーメ', 'メン', '2', 'bowls', '好']);
  });
  test('two Hindi paragraphs that share one word are two paragraphs', () => {
    expect(currentParagraph('कहानी में एक राजा और एक चिड़िया थी। गाड़ी देर से आई।', 'मुझे नींद नहीं आ रही थी। उसमें पाँच सौ रुपये थे।')).toBeNull();
  });
});
