import { describe, expect, test } from 'bun:test';
import { buildSpace, rankCards } from '../src/retrieve';

// Two Cards in 3-D. The background queries all sit near `hub`, so a raw cosine
// favours it for everything: the hubness the z-score exists to correct.
const cards = { hub: [1, 0, 0], niche: [0, 1, 0] };
const background = [[0.9, 0.3, 0.1], [0.95, 0.2, 0.2], [0.85, 0.35, 0.3], [0.9, 0.1, 0.4]];

describe('rankCards', () => {
  test('a query on the hub side of every background query ranks the niche Card first after z-scoring', () => {
    const space = buildSpace(Object.keys(cards), Object.values(cards), background, null);
    // Raw cosine: hub 0.8, niche 0.6. Against the background the niche Card is
    // unusually close and the hub Card is not.
    expect(rankCards(space, [0.8, 0.6, 0])).toEqual(['niche', 'hub']);
  });
  test('centring with one component removed still returns every Card once', () => {
    const space = buildSpace(Object.keys(cards), Object.values(cards), background, 1);
    expect(rankCards(space, [0.2, 0.9, 0.1]).sort()).toEqual(['hub', 'niche']);
  });
  test('the space survives a round trip through JSON', () => {
    const space = buildSpace(Object.keys(cards), Object.values(cards), background, 1);
    const back = JSON.parse(JSON.stringify(space));
    expect(rankCards(back, [0.8, 0.6, 0])).toEqual(rankCards(space, [0.8, 0.6, 0]));
  });
});
