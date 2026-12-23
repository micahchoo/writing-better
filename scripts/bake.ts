// Bake the shipped data from the Writing Better bank:
//   data/cards.json    every Card, in id order
//   data/families.json the family menu (FAMILIES.md table)
//
//   bun scripts/bake.ts
//
// data/cues.json is written by hand: for each Card, how a reader says its
// problem. The card search (src/finder.ts) needs a line for every Card. What a
// change does to the search is measured in ledgers/fifty/writing-better/replay/cards.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Card } from '../src/cards';

const BANK = join(import.meta.dir, '../../../Writing Better');
const PROBES = join(BANK, 'probes/retrieval');
const OUT = join(import.meta.dir, '../data');
mkdirSync(OUT, { recursive: true });

const cards: Card[] = readdirSync(join(BANK, 'bank/cards')).sort()
  .flatMap((f) => JSON.parse(readFileSync(join(BANK, 'bank/cards', f), 'utf8')) as Omit<Card, 'symptoms'>[])
  .map((c) => c as Card);
const symptoms = JSON.parse(readFileSync(join(PROBES, 'symptoms.json'), 'utf8')) as Record<string, string[]>;
for (const c of cards) {
  const s = symptoms[c.id];
  if (!s) throw new Error(`no symptoms for ${c.id}`);
  c.symptoms = s.join(' ');
}
cards.sort((a, b) => a.id.localeCompare(b.id));

const families = readFileSync(join(BANK, 'FAMILIES.md'), 'utf8').split('\n')
  .map((l) => l.match(/^\| `([a-z]+)` \| ([a-z]+) \| (.+) \|$/)).filter((m) => m !== null)
  .map(([, id, level, text]) => ({ id, level, text }));
if (families.length !== 16) throw new Error(`expected 16 families, read ${families.length}`);

const cues = JSON.parse(readFileSync(join(OUT, 'cues.json'), 'utf8')) as Record<string, string>;
for (const c of cards) if (!cues[c.id]) throw new Error(`data/cues.json has no words for ${c.id}`);

writeFileSync(join(OUT, 'cards.json'), JSON.stringify(cards, null, 1));
writeFileSync(join(OUT, 'families.json'), JSON.stringify(families, null, 1));
console.log(`${cards.length} cards, ${families.length} families`);
