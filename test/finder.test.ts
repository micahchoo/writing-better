// The card search through its one function, with the real Cards. Each paragraph is invented for its test.
import { describe, expect, test } from 'bun:test';
import cardsJson from '../data/cards.json';
import cues from '../data/cues.json';
import type { Card } from '../src/cards';
import { cardFinder } from '../src/finder';

const cards = cardsJson as Card[];
const find = cardFinder(cards, cues);
const best = (paragraph: string, claim = '', family = '') => find({ paragraph, claim, family }).slice(0, 3);

describe('cardFinder', () => {
  test('every Card has its words, and every answer holds each Card once', () => {
    expect(Object.keys(cues).sort()).toEqual(cards.map((c) => c.id).sort());
    expect(find({ paragraph: '', claim: '', family: '' }).sort()).toEqual(cards.map((c) => c.id).sort());
  });
  test('what the page shows is enough, when the claim says nothing of use', () => {
    const vague = 'This could be better.';
    expect(best('The soup was very good and really hot. We were extremely hungry, and it was quite late, but the cook was incredibly kind.', vague)).toContain('economy.intensifier');
    expect(best('Rowing home, the lake froze behind us. Tired and wet, the soup tasted better than any meal of that year. We slept until ten.', vague)).toContain('clarity.dangling-modifier');
    expect(best('He walks to the gate and looked at the lock. She waits. He turned the key, and she laughs at him. Then he goes in and closed the door.', vague)).toContain('voice.tense-slip');
  });
  test('the reader’s claim finds its Card on a page with no signal', () => {
    const plain = 'Marta put the lamp on the sill. Outside, a cart went by, and the horse shook its head at the rain.';
    expect(best(plain, 'Two metaphors fight each other here, so the comparison is mixed and illogical.', 'specificity')).toContain('specificity.image-misfit');
    expect(best(plain, 'The narrator claims to know the private thoughts of a real person that nobody could know.', 'voice')).toContain('voice.memoir-mind-reading');
  });
  test('two claims on one paragraph can get different Cards', () => {
    const p = 'Marta put the lamp on the sill. Outside, a cart went by, and the horse shook its head at the rain.';
    expect(best(p, 'The passive voice hides who did it.', 'economy')).not.toEqual(best(p, 'The ending ties everything up and states the lesson.', 'purpose'));
  });
  test('prose without speech gets no Card about dialogue or line breaks, whatever is claimed', () => {
    const got = find({ paragraph: 'The dialogue tags hissed. Dramatic speech verbs and adverbs, and too many.', claim: 'The dialogue tags hiss and the line break ends on a weak word.', family: 'dialogue' });
    const cannot = (id: string) => /^dialogue\.|^lineation\.|\.poem-|unclear-speaker/.test(id);
    expect(got.slice(got.findIndex(cannot)).every(cannot)).toBe(true);
  });
  test('a poem can get them; a list or a hard-wrapped paragraph is not a poem', () => {
    const isAboutLines = (p: string) => best(p, 'The line ends on a weak word.', 'lineation').some((id) => id.startsWith('lineation.'));
    expect(isAboutLines('The kettle on the\nstove is older than\nmy mother and it\nsings when the\nwind is right')).toBe(true);
    expect(isAboutLines('- buy the milk\n- call the\n- write to the\n- mend the gate')).toBe(false);
    expect(isAboutLines('The council met on Tuesday to discuss the new road, and most of the farmers who came to\nthe hall had walked, because the old road was under water again and no car could pass the\nbridge. They waited for two hours in the cold before anyone came out to speak to them, and\nthen it was only the clerk, who had no answer and no key to the room.')).toBe(false);
  });
  test('in another language only the claim decides: the counts know English words', () => {
    const claim = 'Two metaphors fight each other here, so the comparison is mixed and illogical.';
    for (const p of [
      'मैं बाज़ार गया। वहाँ बहुत भीड़ थी। मैंने सब्ज़ी ली और घर आ गया। फिर माँ ने चाय बनाई और हम चुप बैठे रहे।',
      'De man liep naar de winkel. De hond lag op de stoep. De regen was koud. De winkel was dicht. De man had geen geld en we wisten het.',
      'Il a pris le train du soir. La gare était vide. Il a attendu. Le froid est venu sur le quai, et la nuit avec lui.',
    ]) {
      const got = find({ paragraph: p, claim, family: 'specificity' });
      expect(got[0]).toBe('specificity.image-misfit');
      expect(got.indexOf('specificity.no-instance')).toBeGreaterThan(5);
      expect(got.indexOf('rhythm.monotony')).toBeGreaterThan(5);
    }
  });
  test('any text gets an answer: empty, another script, marks only, very long', () => {
    for (const p of ['', '...', '。！？', 'यह एक छोटा सा वाक्य है। दूसरा वाक्य।', '"', '""""', '\n\n', '((((', '🙂🙂'.repeat(200)]) expect(best(p, p)).toHaveLength(3);
    const long = 'He was, as they say, a man of the river, and "never" was his word. '.repeat(1500);
    const start = performance.now();
    expect(best(long, long)).toHaveLength(3);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
